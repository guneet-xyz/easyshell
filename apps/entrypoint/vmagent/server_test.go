//go:build linux

package vmagent

import (
	"bytes"
	"context"
	"encoding/binary"
	"encoding/json"
	"errors"
	"fmt"
	"net"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"

	"golang.org/x/sys/unix"
)

func startTestServer(t *testing.T, cfg Config) (*Client, context.CancelFunc, <-chan error) {
	t.Helper()
	sockPath := filepath.Join(t.TempDir(), "vm-agent.sock")

	ctx, cancel := context.WithCancel(context.Background())
	srv := NewServer(cfg)
	errCh := make(chan error, 1)
	go func() {
		errCh <- srv.Serve(ctx, "unix://"+sockPath)
	}()

	deadline := time.Now().Add(3 * time.Second)
	for time.Now().Before(deadline) {
		conn, err := net.Dial("unix", sockPath)
		if err == nil {
			_ = conn.Close()
			return NewUnixClient(sockPath), cancel, errCh
		}
		time.Sleep(15 * time.Millisecond)
	}
	cancel()
	t.Fatalf("vm-agent test server failed to start on %s", sockPath)
	return nil, nil, nil
}

func waitForProcessGone(t *testing.T, pid int, timeout time.Duration) {
	t.Helper()
	deadline := time.Now().Add(timeout)
	for time.Now().Before(deadline) {
		err := unix.Kill(pid, 0)
		if errors.Is(err, unix.ESRCH) {
			return
		}
		time.Sleep(25 * time.Millisecond)
	}
	t.Fatalf("process %d still alive after %v", pid, timeout)
}

func TestHealthRPC(t *testing.T) {
	tests := []struct {
		name          string
		state         string
		booted        bool
		wantReady     bool
		wantStateResp string
	}{
		{"no_systemd", "", false, true, ""},
		{"systemd_running", "running", true, true, "running"},
		{"systemd_degraded", "degraded", true, true, "degraded"},
		{"systemd_starting", "starting", true, false, "starting"},
		{"systemd_initializing", "initializing", true, false, "initializing"},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			client, cancel, errCh := startTestServer(t, Config{
				SystemdStateFunc: func(context.Context) (string, bool) {
					return tc.state, tc.booted
				},
			})
			defer func() {
				cancel()
				if err := <-errCh; err != nil {
					t.Errorf("Serve returned error: %v", err)
				}
			}()

			resp, err := client.Health()
			if err != nil {
				t.Fatalf("Health() failed: %v", err)
			}
			if !resp.OK {
				t.Fatalf("expected ok=true, got %+v", resp)
			}
			if resp.AgentVersion != AgentVersion {
				t.Errorf("agent_version = %q, want %q", resp.AgentVersion, AgentVersion)
			}
			if resp.PID != os.Getpid() {
				t.Errorf("pid = %d, want %d", resp.PID, os.Getpid())
			}
			if resp.Ready == nil || *resp.Ready != tc.wantReady {
				t.Errorf("ready = %v, want %v", resp.Ready, tc.wantReady)
			}
			if resp.SystemdState != tc.wantStateResp {
				t.Errorf("systemd_state = %q, want %q", resp.SystemdState, tc.wantStateResp)
			}
		})
	}
}

func TestPTYRPC_InteractiveAndResize(t *testing.T) {
	workDir := t.TempDir()
	client, cancel, errCh := startTestServer(t, Config{})
	defer func() {
		cancel()
		if err := <-errCh; err != nil {
			t.Errorf("Serve returned error: %v", err)
		}
	}()

	ptySess, err := client.OpenPTY(Request{
		Shell: "/bin/sh",
		Cwd:   workDir,
		Cols:  80,
		Rows:  24,
		Term:  "xterm-256color",
	})
	if err != nil {
		t.Fatalf("OpenPTY failed: %v", err)
	}
	defer func() { _ = ptySess.Close() }()

	if ptySess.PID <= 0 {
		t.Fatalf("expected positive PTY PID, got %d", ptySess.PID)
	}

	frames := make(chan Frame, 128)
	go func() {
		for {
			f, readErr := ptySess.ReadFrame()
			if readErr != nil {
				close(frames)
				return
			}
			frames <- f
		}
	}()

	waitForOutput := func(substr string, timeout time.Duration) string {
		t.Helper()
		var collected strings.Builder
		timer := time.NewTimer(timeout)
		defer timer.Stop()
		for {
			select {
			case f, ok := <-frames:
				if !ok {
					t.Fatalf("PTY stream closed before %q; got %q", substr, collected.String())
				}
				if f.Type == FrameStdout {
					collected.Write(f.Payload)
					if strings.Contains(collected.String(), substr) {
						return collected.String()
					}
				}
			case <-timer.C:
				t.Fatalf("timed out waiting for %q; got %q", substr, collected.String())
			}
		}
	}

	// 1. Live resize via RESIZE frame (TIOCSWINSZ) and verify via `stty size`.
	if err := ptySess.Resize(132, 43); err != nil {
		t.Fatalf("Resize failed: %v", err)
	}
	if err := ptySess.WriteInput([]byte("stty size\n")); err != nil {
		t.Fatalf("WriteInput failed: %v", err)
	}
	waitForOutput("43 132", 3*time.Second)

	// 2. Interactive command & TERM check.
	if err := ptySess.WriteInput([]byte("echo \"VM_PTY:$TERM\"\n")); err != nil {
		t.Fatalf("WriteInput failed: %v", err)
	}
	waitForOutput("VM_PTY:xterm-256color", 3*time.Second)

	// 3. Ctrl-C interrupts blocking foreground process.
	if err := ptySess.WriteInput([]byte("sleep 30\n")); err != nil {
		t.Fatalf("WriteInput failed: %v", err)
	}
	time.Sleep(150 * time.Millisecond)
	if err := ptySess.WriteInput([]byte("\x03")); err != nil {
		t.Fatalf("WriteInput Ctrl-C failed: %v", err)
	}
	if err := ptySess.WriteInput([]byte("echo AFTER_CTRL_C\n")); err != nil {
		t.Fatalf("WriteInput failed: %v", err)
	}
	waitForOutput("AFTER_CTRL_C", 3*time.Second)

	// 4. Exit shell and assert EXIT frame carries exact exit code.
	if err := ptySess.WriteInput([]byte("exit 7\n")); err != nil {
		t.Fatalf("WriteInput exit failed: %v", err)
	}
	timer := time.NewTimer(3 * time.Second)
	defer timer.Stop()
	for {
		select {
		case f, ok := <-frames:
			if !ok {
				t.Fatal("PTY stream closed before EXIT frame")
			}
			if f.Type == FrameExit {
				var exit ExitPayload
				if err := json.Unmarshal(f.Payload, &exit); err != nil {
					t.Fatalf("unmarshal EXIT: %v", err)
				}
				if exit.Code != 7 {
					t.Fatalf("EXIT code = %d, want 7", exit.Code)
				}
				return
			}
		case <-timer.C:
			t.Fatal("timed out waiting for PTY EXIT frame")
		}
	}
}

func TestPTYRPC_ClientDisconnectReapsProcessGroup(t *testing.T) {
	workDir := t.TempDir()
	client, cancel, errCh := startTestServer(t, Config{
		KillGracePeriod: 150 * time.Millisecond,
	})
	defer func() {
		cancel()
		if err := <-errCh; err != nil {
			t.Errorf("Serve returned error: %v", err)
		}
	}()

	ptySess, err := client.OpenPTY(Request{
		Shell: "/bin/sh",
		Cwd:   workDir,
	})
	if err != nil {
		t.Fatalf("OpenPTY failed: %v", err)
	}

	// Spawn a background child in the PTY's process group and print its PID.
	if err := ptySess.WriteInput([]byte("sleep 60 & echo \"GRANDCHILD_PID=$!\"\n")); err != nil {
		t.Fatalf("WriteInput failed: %v", err)
	}

	var out strings.Builder
	var grandchildPID int
	deadline := time.Now().Add(3 * time.Second)
	for time.Now().Before(deadline) && grandchildPID == 0 {
		_ = ptySess.Conn.SetReadDeadline(time.Now().Add(500 * time.Millisecond))
		f, readErr := ptySess.ReadFrame()
		if readErr != nil {
			t.Fatalf("ReadFrame failed: %v; output=%q", readErr, out.String())
		}
		if f.Type == FrameStdout {
			out.Write(f.Payload)
			for _, line := range strings.Split(out.String(), "\n") {
				line = strings.TrimSpace(strings.TrimSuffix(line, "\r"))
				if idx := strings.Index(line, "GRANDCHILD_PID="); idx >= 0 {
					pidStr := strings.TrimSpace(line[idx+len("GRANDCHILD_PID="):])
					if parsed, convErr := strconv.Atoi(pidStr); convErr == nil && parsed > 0 {
						grandchildPID = parsed
					}
				}
			}
		}
	}
	if grandchildPID == 0 {
		t.Fatalf("did not capture GRANDCHILD_PID; output=%q", out.String())
	}

	// Disconnect client abruptly.
	_ = ptySess.Close()

	// Both the PTY leader and background grandchild must be terminated and reaped.
	waitForProcessGone(t, ptySess.PID, 3*time.Second)
	waitForProcessGone(t, grandchildPID, 3*time.Second)
}

func TestExecRPC_StdinExitCodesAndStderr(t *testing.T) {
	workDir := t.TempDir()
	client, cancel, errCh := startTestServer(t, Config{})
	defer func() {
		cancel()
		if err := <-errCh; err != nil {
			t.Errorf("Serve returned error: %v", err)
		}
	}()

	t.Run("stdin_piping", func(t *testing.T) {
		payload := bytes.Repeat([]byte("line-data-0123456789\n"), 2000) // ~42 KiB (multi-chunk)
		res, err := client.Exec(Request{
			Command: "/bin/cat",
			Cwd:     workDir,
		}, payload)
		if err != nil {
			t.Fatalf("Exec(cat) failed: %v", err)
		}
		if res.ExitCode != 0 || res.TimedOut || res.Truncated {
			t.Fatalf("unexpected ExecResult: code=%d timedOut=%v truncated=%v", res.ExitCode, res.TimedOut, res.Truncated)
		}
		if !bytes.Equal(res.Stdout, payload) {
			t.Fatalf("stdout len=%d, want len=%d", len(res.Stdout), len(payload))
		}
	})

	t.Run("stderr_and_nonzero_exit", func(t *testing.T) {
		res, err := client.Exec(Request{
			Command:    "/bin/sh",
			Args:       []string{"-c", "echo out-msg; echo err-msg >&2; exit 42"},
			Cwd:        workDir,
			CloseStdin: true,
		}, nil)
		if err != nil {
			t.Fatalf("Exec failed: %v", err)
		}
		if res.ExitCode != 42 {
			t.Fatalf("exit_code = %d, want 42", res.ExitCode)
		}
		if strings.TrimSpace(string(res.Stdout)) != "out-msg" {
			t.Fatalf("stdout = %q, want %q", string(res.Stdout), "out-msg")
		}
		if strings.TrimSpace(string(res.Stderr)) != "err-msg" {
			t.Fatalf("stderr = %q, want %q", string(res.Stderr), "err-msg")
		}
	})
}

func TestExecRPC_TimeoutKillsProcessGroup(t *testing.T) {
	workDir := t.TempDir()
	client, cancel, errCh := startTestServer(t, Config{})
	defer func() {
		cancel()
		if err := <-errCh; err != nil {
			t.Errorf("Serve returned error: %v", err)
		}
	}()

	res, err := client.Exec(Request{
		Command:    "/bin/sh",
		Args:       []string{"-c", "sleep 60 & echo BG_PID=$!; exec sleep 60"},
		Cwd:        workDir,
		TimeoutMs:  200,
		CloseStdin: true,
	}, nil)
	if err != nil {
		t.Fatalf("Exec timeout test failed: %v", err)
	}
	if !res.TimedOut {
		t.Fatalf("expected timed_out=true, got %+v", res)
	}
	if res.Signal != "SIGKILL" {
		t.Fatalf("expected signal=SIGKILL, got %q (code=%d)", res.Signal, res.ExitCode)
	}

	waitForProcessGone(t, res.PID, 2*time.Second)
	for _, line := range strings.Split(string(res.Stdout), "\n") {
		if strings.HasPrefix(line, "BG_PID=") {
			if bgPID, convErr := strconv.Atoi(strings.TrimPrefix(line, "BG_PID=")); convErr == nil && bgPID > 0 {
				waitForProcessGone(t, bgPID, 2*time.Second)
			}
		}
	}
}

func TestExecRPC_OutputCapTruncation(t *testing.T) {
	workDir := t.TempDir()
	client, cancel, errCh := startTestServer(t, Config{})
	defer func() {
		cancel()
		if err := <-errCh; err != nil {
			t.Errorf("Serve returned error: %v", err)
		}
	}()

	const limit = 4096
	res, err := client.Exec(Request{
		Command:        "/bin/sh",
		Args:           []string{"-c", "dd if=/dev/zero bs=4096 count=128 2>/dev/null | tr '\\0' 'A'"},
		Cwd:            workDir,
		MaxOutputBytes: limit,
		TimeoutMs:      5000,
		CloseStdin:     true,
	}, nil)
	if err != nil {
		t.Fatalf("Exec truncation test failed: %v", err)
	}
	if !res.Truncated {
		t.Fatalf("expected truncated=true, got %+v", res)
	}
	if len(res.Stdout)+len(res.Stderr) > limit {
		t.Fatalf("combined output %d exceeded cap %d", len(res.Stdout)+len(res.Stderr), limit)
	}
	waitForProcessGone(t, res.PID, 2*time.Second)
}

func TestVerifyRPC_HardenedCleanEnvAndStdinOnly(t *testing.T) {
	// Poison the agent's own environment with every #601 hijack variable.
	t.Setenv("ENV", "/tmp/evil-env.sh")
	t.Setenv("BASH_ENV", "/tmp/evil-bash-env.sh")
	t.Setenv("LD_PRELOAD", "/tmp/evil-preload.so")
	t.Setenv("LD_LIBRARY_PATH", "/tmp/evil-lib")
	t.Setenv("CDPATH", "/tmp")
	t.Setenv("PYTHONPATH", "/tmp/evil-py")
	t.Setenv("OPENSSL_CONF", "/tmp/evil-openssl.cnf")
	t.Setenv("OPENSSL_MODULES", "/tmp/evil-openssl-mods")
	t.Setenv("UNTRUSTED_HOST_VAR", "leak")

	workDir := t.TempDir()
	client, cancel, errCh := startTestServer(t, Config{
		VerifyShell:     "/bin/sh",
		VerifyShellArgs: []string{"-s"},
	})
	defer func() {
		cancel()
		if err := <-errCh; err != nil {
			t.Errorf("Serve returned error: %v", err)
		}
	}()

	verifyScript := `
set -eu
fail=""
check_unset() {
  eval "val=\${$1+SET}"
  if [ "$val" = "SET" ]; then
    fail="${fail}unset:$1;"
  fi
}
for v in ENV BASH_ENV LD_PRELOAD LD_LIBRARY_PATH CDPATH PYTHONPATH OPENSSL_CONF OPENSSL_MODULES UNTRUSTED_HOST_VAR REQ_INJECTED; do
  check_unset "$v"
done

[ "$PATH" = "/usr/sbin:/usr/bin:/sbin:/bin" ] || fail="${fail}PATH=$PATH;"
[ "$HOME" = "/root" ] || fail="${fail}HOME=$HOME;"
[ "$TERM" = "xterm-256color" ] || fail="${fail}TERM=$TERM;"
[ "$PYTHONNOUSERSITE" = "1" ] || fail="${fail}PYTHONNOUSERSITE;"
[ "$PYTHONSAFEPATH" = "1" ] || fail="${fail}PYTHONSAFEPATH;"

# Ensure no script file was written into workDir.
file_count=$(ls -A . | wc -l | tr -d ' ')
[ "$file_count" = "0" ] || fail="${fail}files=$file_count;"

if [ -n "$fail" ]; then
  printf '{"passed":false,"score":0,"max_score":1,"checks":[{"name":"hardening","passed":false,"message":"%s"}]}\n' "$fail"
  exit 1
fi
printf '{"passed":true,"score":1,"max_score":1,"checks":[{"name":"hardening","passed":true}]}\n'
`

	// Also attempt to inject untrusted Command/Env via the wire request; verify MUST ignore them.
	res, err := client.Verify(Request{
		Command: "/bin/false",
		Env:     []string{"REQ_INJECTED=evil", "LD_PRELOAD=/evil.so"},
		Cwd:     workDir,
	}, []byte(verifyScript))
	if err != nil {
		t.Fatalf("Verify RPC failed: %v", err)
	}
	if res.ExitCode != 0 {
		t.Fatalf("verify exited %d; stdout=%q stderr=%q", res.ExitCode, string(res.Stdout), string(res.Stderr))
	}

	var parsed struct {
		Passed   bool `json:"passed"`
		Score    int  `json:"score"`
		MaxScore int  `json:"max_score"`
		Checks   []struct {
			Name    string `json:"name"`
			Passed  bool   `json:"passed"`
			Message string `json:"message"`
		} `json:"checks"`
	}
	if err := json.Unmarshal(res.Stdout, &parsed); err != nil {
		t.Fatalf("invalid verify JSON %q: %v", string(res.Stdout), err)
	}
	if !parsed.Passed || parsed.Score != 1 || len(parsed.Checks) != 1 || !parsed.Checks[0].Passed {
		t.Fatalf("unexpected verify payload: %+v", parsed)
	}

	// Double-check workDir remains completely empty (script never touched disk).
	entries, err := os.ReadDir(workDir)
	if err != nil {
		t.Fatalf("ReadDir: %v", err)
	}
	if len(entries) != 0 {
		t.Fatalf("expected zero files written to disk, found %d", len(entries))
	}
}

func TestSnapshotRPC(t *testing.T) {
	homeDir := t.TempDir()
	outsideDir := t.TempDir()

	if err := os.MkdirAll(filepath.Join(homeDir, "sub"), 0o755); err != nil {
		t.Fatalf("mkdir: %v", err)
	}
	if err := os.WriteFile(filepath.Join(homeDir, "a.txt"), []byte("hello\n"), 0o644); err != nil {
		t.Fatalf("write a.txt: %v", err)
	}
	if err := os.WriteFile(filepath.Join(homeDir, "sub", "b.txt"), []byte("nested"), 0o644); err != nil {
		t.Fatalf("write b.txt: %v", err)
	}

	secretFile := filepath.Join(outsideDir, "secret.txt")
	if err := os.WriteFile(secretFile, []byte("top-secret"), 0o600); err != nil {
		t.Fatalf("write secret: %v", err)
	}
	// File symlink and directory symlink inside homeDir must both be skipped.
	if err := os.Symlink(secretFile, filepath.Join(homeDir, "leak-file.txt")); err != nil {
		t.Fatalf("symlink file: %v", err)
	}
	if err := os.Symlink(outsideDir, filepath.Join(homeDir, "leak-dir")); err != nil {
		t.Fatalf("symlink dir: %v", err)
	}

	// Symlinked root directory pointing to outsideDir must also be skipped!
	symlinkRoot := filepath.Join(t.TempDir(), "fake-home")
	if err := os.Symlink(outsideDir, symlinkRoot); err != nil {
		t.Fatalf("symlink root: %v", err)
	}

	client, cancel, errCh := startTestServer(t, Config{
		SnapshotRoot: homeDir,
	})
	defer func() {
		cancel()
		if err := <-errCh; err != nil {
			t.Errorf("Serve returned error: %v", err)
		}
	}()

	t.Run("regular_files_and_skips_symlinks", func(t *testing.T) {
		resp, err := client.Snapshot("", 0)
		if err != nil {
			t.Fatalf("Snapshot() failed: %v", err)
		}
		if !resp.OK {
			t.Fatalf("expected ok=true, got %+v", resp)
		}
		var fsMap map[string]string
		if err := json.Unmarshal([]byte(resp.Snapshot), &fsMap); err != nil {
			t.Fatalf("invalid snapshot JSON %q: %v", resp.Snapshot, err)
		}
		if len(fsMap) != 2 || fsMap["a.txt"] != "hello\n" || fsMap["sub/b.txt"] != "nested" {
			t.Fatalf("unexpected snapshot map: %+v", fsMap)
		}
		if _, leaked := fsMap["leak-file.txt"]; leaked {
			t.Fatal("file symlink was leaked into snapshot")
		}
		if _, leaked := fsMap["leak-dir/secret.txt"]; leaked {
			t.Fatal("directory symlink was leaked into snapshot")
		}
	})

	t.Run("skips_symlinked_root", func(t *testing.T) {
		resp, err := client.Snapshot(symlinkRoot, 0)
		if err != nil {
			t.Fatalf("Snapshot(symlinkRoot) failed: %v", err)
		}
		if !resp.OK {
			t.Fatalf("expected ok=true with empty map for symlinked root, got %+v", resp)
		}
		if resp.Snapshot != "{}" {
			t.Fatalf("expected empty snapshot {} for symlinked root, got %q", resp.Snapshot)
		}
	})

	t.Run("blocks_path_traversal", func(t *testing.T) {
		for _, bad := range []string{"../etc", "/home/../etc", "relative/path"} {
			resp, err := client.Snapshot(bad, 0)
			if err != nil {
				t.Fatalf("Snapshot(%q) transport error: %v", bad, err)
			}
			if resp.OK || resp.ErrorCode != "invalid_path" {
				t.Fatalf("Snapshot(%q) = %+v, want invalid_path error", bad, resp)
			}
		}
	})

	t.Run("enforces_size_cap", func(t *testing.T) {
		bigDir := t.TempDir()
		// 1 MiB + 1 byte regular file must trigger snapshot_too_large with default cap.
		if err := os.WriteFile(filepath.Join(bigDir, "big.bin"), bytes.Repeat([]byte("x"), 1024*1024+1), 0o644); err != nil {
			t.Fatalf("write big.bin: %v", err)
		}
		resp, err := client.Snapshot(bigDir, 0)
		if err != nil {
			t.Fatalf("Snapshot(bigDir) transport error: %v", err)
		}
		if resp.OK || resp.ErrorCode != "snapshot_too_large" {
			t.Fatalf("expected snapshot_too_large, got %+v", resp)
		}

		// Also test custom small cap exceeding JSON encoding overhead.
		respSmall, err := client.Snapshot(homeDir, 15)
		if err != nil {
			t.Fatalf("Snapshot(small cap) transport error: %v", err)
		}
		if respSmall.OK || respSmall.ErrorCode != "snapshot_too_large" {
			t.Fatalf("expected snapshot_too_large for small cap, got %+v", respSmall)
		}
	})

	t.Run("skips_unix_socket", func(t *testing.T) {
		sockDir := t.TempDir()
		if err := os.WriteFile(filepath.Join(sockDir, "ok.txt"), []byte("kept"), 0o644); err != nil {
			t.Fatalf("write ok.txt: %v", err)
		}
		sockPath := filepath.Join(sockDir, "app.sock")
		ln, err := net.Listen("unix", sockPath)
		if err != nil {
			t.Fatalf("listen unix: %v", err)
		}
		defer func() { _ = ln.Close() }()

		// 1. End-to-end snapshot RPC must cleanly skip the Unix socket.
		resp, err := client.Snapshot(sockDir, 0)
		if err != nil {
			t.Fatalf("Snapshot(sockDir) failed: %v", err)
		}
		if !resp.OK {
			t.Fatalf("expected ok=true, got %+v", resp)
		}
		var fsMap map[string]string
		if err := json.Unmarshal([]byte(resp.Snapshot), &fsMap); err != nil {
			t.Fatalf("unmarshal snapshot: %v", err)
		}
		if len(fsMap) != 1 || fsMap["ok.txt"] != "kept" {
			t.Fatalf("unexpected snapshot map with unix socket: %+v", fsMap)
		}

		// 2. Simulate TOCTOU swap to Unix socket directly on readSnapshotFileAt (ENXIO).
		dirFD, err := unix.Open(sockDir, unix.O_RDONLY|unix.O_DIRECTORY|unix.O_NOFOLLOW|unix.O_CLOEXEC, 0)
		if err != nil {
			t.Fatalf("open sockDir: %v", err)
		}
		defer func() { _ = unix.Close(dirFD) }()

		var total int64
		directMap := make(map[string]string)
		if err := readSnapshotFileAt(dirFD, "app.sock", "app.sock", 1024, &total, directMap); err != nil {
			t.Fatalf("readSnapshotFileAt on Unix socket returned error (expected ENXIO skip): %v", err)
		}
		if len(directMap) != 0 {
			t.Fatalf("expected Unix socket to be skipped, got %+v", directMap)
		}
	})
}

func TestProtocolErrorResponses(t *testing.T) {
	client, cancel, errCh := startTestServer(t, Config{})
	defer func() {
		cancel()
		if err := <-errCh; err != nil {
			t.Errorf("Serve returned error: %v", err)
		}
	}()

	t.Run("oversized_frame", func(t *testing.T) {
		conn, err := client.Dial()
		if err != nil {
			t.Fatalf("dial: %v", err)
		}
		defer func() { _ = conn.Close() }()

		var hdr [HeaderSize]byte
		hdr[0] = byte(FrameReq)
		binary.BigEndian.PutUint32(hdr[1:HeaderSize], MaxFramePayloadBytes+10)
		if _, err := conn.Write(hdr[:]); err != nil {
			t.Fatalf("write oversized header: %v", err)
		}
		resp, err := readResponseFrame(conn)
		if err != nil {
			t.Fatalf("read error response: %v", err)
		}
		if resp.OK || resp.ErrorCode != "frame_too_large" {
			t.Fatalf("expected frame_too_large, got %+v", resp)
		}
	})

	t.Run("unknown_op", func(t *testing.T) {
		conn, err := client.Dial()
		if err != nil {
			t.Fatalf("dial: %v", err)
		}
		defer func() { _ = conn.Close() }()

		if err := WriteJSONFrame(conn, FrameReq, Request{Op: "bogus"}); err != nil {
			t.Fatalf("write req: %v", err)
		}
		resp, err := readResponseFrame(conn)
		if err != nil {
			t.Fatalf("read resp: %v", err)
		}
		if resp.OK || resp.ErrorCode != "unknown_op" {
			t.Fatalf("expected unknown_op, got %+v", resp)
		}
	})

	t.Run("non_req_first_frame", func(t *testing.T) {
		conn, err := client.Dial()
		if err != nil {
			t.Fatalf("dial: %v", err)
		}
		defer func() { _ = conn.Close() }()

		if err := WriteFrame(conn, FrameStdin, []byte("hi")); err != nil {
			t.Fatalf("write stdin: %v", err)
		}
		resp, err := readResponseFrame(conn)
		if err != nil {
			t.Fatalf("read resp: %v", err)
		}
		if resp.OK || resp.ErrorCode != "invalid_frame" {
			t.Fatalf("expected invalid_frame, got %+v", resp)
		}
	})
}

func TestConcurrentRPCsAndGracefulShutdown(t *testing.T) {
	workDir := t.TempDir()
	if err := os.WriteFile(filepath.Join(workDir, "f.txt"), []byte("ok"), 0o644); err != nil {
		t.Fatalf("write f.txt: %v", err)
	}

	client, cancel, errCh := startTestServer(t, Config{
		SnapshotRoot:    workDir,
		KillGracePeriod: 150 * time.Millisecond,
	})

	// Open a long-running PTY to prove unary/exec RPCs have zero head-of-line blocking.
	ptySess, err := client.OpenPTY(Request{
		Shell: "/bin/sh",
		Cwd:   workDir,
	})
	if err != nil {
		t.Fatalf("OpenPTY failed: %v", err)
	}
	defer func() { _ = ptySess.Close() }()

	// Run concurrent health + snapshot + 5 exec RPCs while PTY is active.
	var wg sync.WaitGroup
	errs := make(chan error, 10)
	for i := 0; i < 5; i++ {
		idx := i
		wg.Add(1)
		go func() {
			defer wg.Done()
			res, execErr := client.Exec(Request{
				Command:    "/bin/sh",
				Args:       []string{"-c", fmt.Sprintf("echo CONC_%d", idx)},
				Cwd:        workDir,
				CloseStdin: true,
			}, nil)
			if execErr != nil {
				errs <- execErr
				return
			}
			if res.ExitCode != 0 || strings.TrimSpace(string(res.Stdout)) != fmt.Sprintf("CONC_%d", idx) {
				errs <- fmt.Errorf("unexpected exec %d result: code=%d out=%q", idx, res.ExitCode, string(res.Stdout))
			}
		}()
	}

	wg.Add(2)
	go func() {
		defer wg.Done()
		if resp, healthErr := client.Health(); healthErr != nil || !resp.OK {
			errs <- fmt.Errorf("health failed: resp=%+v err=%v", resp, healthErr)
		}
	}()
	go func() {
		defer wg.Done()
		if resp, snapErr := client.Snapshot("", 0); snapErr != nil || !resp.OK {
			errs <- fmt.Errorf("snapshot failed: resp=%+v err=%v", resp, snapErr)
		}
	}()

	wg.Wait()
	close(errs)
	for e := range errs {
		t.Fatalf("concurrent RPC failed: %v", e)
	}

	// Start a blocking exec RPC, then trigger graceful server shutdown.
	execDone := make(chan struct{})
	go func() {
		defer close(execDone)
		_, _ = client.Exec(Request{
			Command:    "/bin/sleep",
			Args:       []string{"60"},
			Cwd:        workDir,
			TimeoutMs:  30000,
			CloseStdin: true,
		}, nil)
	}()
	time.Sleep(100 * time.Millisecond)

	cancel()

	select {
	case serveErr := <-errCh:
		if serveErr != nil {
			t.Fatalf("Serve returned unexpected error on graceful shutdown: %v", serveErr)
		}
	case <-time.After(3 * time.Second):
		t.Fatal("Serve did not shut down cleanly within 3s")
	}

	select {
	case <-execDone:
	case <-time.After(2 * time.Second):
		t.Fatal("in-flight exec client did not exit after server shutdown")
	}

	waitForProcessGone(t, ptySess.PID, 2*time.Second)
}

func TestGracefulShutdownWithIdlePreReqConn(t *testing.T) {
	client, cancel, errCh := startTestServer(t, Config{})

	// Open an idle connection and send NOTHING (pre-REQ state).
	idleConn, err := client.Dial()
	if err != nil {
		cancel()
		t.Fatalf("dial idle conn: %v", err)
	}
	defer func() { _ = idleConn.Close() }()

	// Give the server goroutine a moment to park inside ReadFrame(conn).
	time.Sleep(50 * time.Millisecond)

	cancel()

	select {
	case serveErr := <-errCh:
		if serveErr != nil {
			t.Fatalf("Serve returned unexpected error: %v", serveErr)
		}
	case <-time.After(1 * time.Second):
		t.Fatal("Serve hung on graceful shutdown with an idle pre-REQ connection")
	}
}

func TestPTYRPC_ConcurrentResizeAndTeardown(t *testing.T) {
	workDir := t.TempDir()
	client, cancel, errCh := startTestServer(t, Config{
		KillGracePeriod: 100 * time.Millisecond,
	})
	defer func() {
		cancel()
		if err := <-errCh; err != nil {
			t.Errorf("Serve returned error: %v", err)
		}
	}()

	for iter := 0; iter < 5; iter++ {
		ptySess, err := client.OpenPTY(Request{
			Shell: "/bin/sh",
			Cwd:   workDir,
		})
		if err != nil {
			t.Fatalf("iter %d: OpenPTY failed: %v", iter, err)
		}

		// Rapidly send RESIZE frames while tearing down the PTY from another goroutine.
		var wg sync.WaitGroup
		wg.Add(1)
		go func() {
			defer wg.Done()
			for i := 0; i < 50; i++ {
				if err := ptySess.Resize(80+(i%40), 24+(i%20)); err != nil {
					return
				}
			}
		}()

		time.Sleep(10 * time.Millisecond)
		_ = ptySess.Close()
		wg.Wait()
		waitForProcessGone(t, ptySess.PID, 2*time.Second)
	}
}

func readAndCleanupPIDFile(t *testing.T, pidFile string) int {
	t.Helper()
	raw, err := os.ReadFile(pidFile)
	if err != nil {
		t.Fatalf("read pidfile %s: %v", pidFile, err)
	}
	pid, err := strconv.Atoi(strings.TrimSpace(string(raw)))
	if err != nil || pid <= 1 {
		t.Fatalf("invalid pid in %s: %q (err=%v)", pidFile, string(raw), err)
	}
	t.Cleanup(func() {
		_ = unix.Kill(-pid, unix.SIGKILL)
		_ = unix.Kill(pid, unix.SIGKILL)
	})
	return pid
}

func TestExecRPC_SetsidDescendantDoesNotHang(t *testing.T) {
	setsidPath, err := exec.LookPath("setsid")
	if err != nil {
		t.Fatalf("setsid binary required for regression test: %v", err)
	}

	t.Run("normal_exit_with_setsid_holding_stdout_stderr", func(t *testing.T) {
		workDir := t.TempDir()
		pidFile := filepath.Join(workDir, "setsid.pid")

		client, cancel, errCh := startTestServer(t, Config{
			PipeDrainGrace: 80 * time.Millisecond,
		})
		defer func() {
			cancel()
			select {
			case serveErr := <-errCh:
				if serveErr != nil {
					t.Errorf("Serve returned error: %v", serveErr)
				}
			case <-time.After(1 * time.Second):
				t.Errorf("Serve hung during shutdown after setsid exec")
			}
		}()

		script := `
echo BEFORE_SETSID
echo ERR_BEFORE >&2
"$1" /bin/sh -c 'echo $$ > "$1.tmp" && mv "$1.tmp" "$1"; exec /bin/sleep 30' _ "$2" &
while [ ! -s "$2" ]; do :; done
echo AFTER_SETSID
`
		start := time.Now()
		res, err := client.Exec(Request{
			Command:    "/bin/sh",
			Args:       []string{"-c", script, "_", setsidPath, pidFile},
			Cwd:        workDir,
			TimeoutMs:  10000,
			CloseStdin: true,
		}, nil)
		elapsed := time.Since(start)
		if err != nil {
			t.Fatalf("Exec failed: %v", err)
		}

		setsidPID := readAndCleanupPIDFile(t, pidFile)

		if elapsed > 1500*time.Millisecond {
			t.Fatalf("Exec took %v with setsid descendant holding stdout/stderr open (want < 1.5s)", elapsed)
		}
		if res.ExitCode != 0 || res.TimedOut || res.Truncated {
			t.Fatalf("unexpected ExecResult: code=%d timedOut=%v truncated=%v", res.ExitCode, res.TimedOut, res.Truncated)
		}
		if !strings.Contains(string(res.Stdout), "BEFORE_SETSID") || !strings.Contains(string(res.Stdout), "AFTER_SETSID") {
			t.Fatalf("expected stdout markers, got %q", string(res.Stdout))
		}
		if !strings.Contains(string(res.Stderr), "ERR_BEFORE") {
			t.Fatalf("expected stderr marker, got %q", string(res.Stderr))
		}
		// Prove the setsid descendant was genuinely still alive (and holding the
		// inherited pipe write ends open) when Exec returned.
		if killErr := unix.Kill(setsidPID, 0); killErr != nil {
			t.Fatalf("expected setsid descendant %d to still be alive (proving bounded drain, not EOF), got %v", setsidPID, killErr)
		}
	})

	t.Run("timeout_with_setsid_descendant", func(t *testing.T) {
		workDir := t.TempDir()
		pidFile := filepath.Join(workDir, "setsid-timeout.pid")

		client, cancel, errCh := startTestServer(t, Config{
			PipeDrainGrace: 80 * time.Millisecond,
		})
		defer func() {
			cancel()
			select {
			case serveErr := <-errCh:
				if serveErr != nil {
					t.Errorf("Serve returned error: %v", serveErr)
				}
			case <-time.After(1 * time.Second):
				t.Errorf("Serve hung during shutdown after setsid timeout")
			}
		}()

		script := `
echo BEFORE_TIMEOUT
"$1" /bin/sh -c 'echo $$ > "$1.tmp" && mv "$1.tmp" "$1"; exec /bin/sleep 30' _ "$2" &
while [ ! -s "$2" ]; do :; done
exec /bin/sleep 30
`
		start := time.Now()
		res, err := client.Exec(Request{
			Command:    "/bin/sh",
			Args:       []string{"-c", script, "_", setsidPath, pidFile},
			Cwd:        workDir,
			TimeoutMs:  200,
			CloseStdin: true,
		}, nil)
		elapsed := time.Since(start)
		if err != nil {
			t.Fatalf("Exec timeout test failed: %v", err)
		}

		_ = readAndCleanupPIDFile(t, pidFile)

		if elapsed > 1500*time.Millisecond {
			t.Fatalf("timed-out Exec took %v with setsid descendant (want < 1.5s)", elapsed)
		}
		if !res.TimedOut {
			t.Fatalf("expected timed_out=true, got %+v", res)
		}
		if res.Signal != "SIGKILL" {
			t.Fatalf("expected signal=SIGKILL, got %q (code=%d)", res.Signal, res.ExitCode)
		}
		if !strings.Contains(string(res.Stdout), "BEFORE_TIMEOUT") {
			t.Fatalf("expected BEFORE_TIMEOUT in stdout, got %q", string(res.Stdout))
		}
		waitForProcessGone(t, res.PID, 2*time.Second)
	})

	t.Run("timeout_with_double_forked_setsid_descendant", func(t *testing.T) {
		workDir := t.TempDir()
		pidFile := filepath.Join(workDir, "setsid-doublefork.pid")

		client, cancel, errCh := startTestServer(t, Config{
			PipeDrainGrace: 80 * time.Millisecond,
		})
		defer func() {
			cancel()
			select {
			case serveErr := <-errCh:
				if serveErr != nil {
					t.Errorf("Serve returned error: %v", serveErr)
				}
			case <-time.After(1 * time.Second):
				t.Errorf("Serve hung during shutdown after double-fork setsid timeout")
			}
		}()

		// Subshell forks setsid and exits immediately, reparenting setsid to PID 1
		// while it continues holding stdout/stderr open.
		script := `
echo DOUBLE_FORK
("$1" /bin/sh -c 'echo $$ > "$1.tmp" && mv "$1.tmp" "$1"; exec /bin/sleep 30' _ "$2" &)
while [ ! -s "$2" ]; do :; done
exec /bin/sleep 30
`
		start := time.Now()
		res, err := client.Exec(Request{
			Command:    "/bin/sh",
			Args:       []string{"-c", script, "_", setsidPath, pidFile},
			Cwd:        workDir,
			TimeoutMs:  200,
			CloseStdin: true,
		}, nil)
		elapsed := time.Since(start)
		if err != nil {
			t.Fatalf("Exec double-fork timeout test failed: %v", err)
		}

		_ = readAndCleanupPIDFile(t, pidFile)

		if elapsed > 1500*time.Millisecond {
			t.Fatalf("double-fork timed-out Exec took %v (want < 1.5s)", elapsed)
		}
		if !res.TimedOut {
			t.Fatalf("expected timed_out=true, got %+v", res)
		}
		if !strings.Contains(string(res.Stdout), "DOUBLE_FORK") {
			t.Fatalf("expected DOUBLE_FORK in stdout, got %q", string(res.Stdout))
		}
		waitForProcessGone(t, res.PID, 2*time.Second)
	})

	t.Run("verify_with_setsid_descendant", func(t *testing.T) {
		workDir := t.TempDir()
		pidFile := filepath.Join(workDir, "setsid-verify.pid")

		client, cancel, errCh := startTestServer(t, Config{
			VerifyShell:     "/bin/sh",
			VerifyShellArgs: []string{"-s"},
			PipeDrainGrace:  80 * time.Millisecond,
		})
		defer func() {
			cancel()
			select {
			case serveErr := <-errCh:
				if serveErr != nil {
					t.Errorf("Serve returned error: %v", serveErr)
				}
			case <-time.After(1 * time.Second):
				t.Errorf("Serve hung during shutdown after setsid verify")
			}
		}()

		verifyScript := fmt.Sprintf(`
%q /bin/sh -c 'echo $$ > "$1.tmp" && mv "$1.tmp" "$1"; exec /bin/sleep 30' _ %q &
while [ ! -s %q ]; do :; done
printf '{"passed":true}\n'
`, setsidPath, pidFile, pidFile)

		start := time.Now()
		res, err := client.Verify(Request{
			Cwd:       workDir,
			TimeoutMs: 10000,
		}, []byte(verifyScript))
		elapsed := time.Since(start)
		if err != nil {
			t.Fatalf("Verify failed: %v", err)
		}

		_ = readAndCleanupPIDFile(t, pidFile)

		if elapsed > 1500*time.Millisecond {
			t.Fatalf("Verify took %v with setsid descendant (want < 1.5s)", elapsed)
		}
		if res.ExitCode != 0 {
			t.Fatalf("Verify exit code = %d, want 0 (stderr=%q)", res.ExitCode, string(res.Stderr))
		}
		if strings.TrimSpace(string(res.Stdout)) != `{"passed":true}` {
			t.Fatalf("Verify stdout = %q, want %q", string(res.Stdout), `{"passed":true}`)
		}
	})
}

func TestPTYRPC_SetsidDescendantDoesNotHang(t *testing.T) {
	setsidPath, err := exec.LookPath("setsid")
	if err != nil {
		t.Fatalf("setsid binary required for regression test: %v", err)
	}

	t.Run("shell_exit_with_setsid_holding_slave_pty", func(t *testing.T) {
		workDir := t.TempDir()
		pidFile := filepath.Join(workDir, "pty-setsid.pid")

		client, cancel, errCh := startTestServer(t, Config{
			PipeDrainGrace: 80 * time.Millisecond,
		})

		ptySess, err := client.OpenPTY(Request{
			Shell: "/bin/sh",
			Cwd:   workDir,
			Env: []string{
				"SETSID_BIN=" + setsidPath,
				"PIDFILE=" + pidFile,
			},
		})
		if err != nil {
			cancel()
			t.Fatalf("OpenPTY failed: %v", err)
		}
		defer func() { _ = ptySess.Close() }()

		cmdLine := `"$SETSID_BIN" /bin/sh -c 'echo $$ > "$PIDFILE.tmp" && mv "$PIDFILE.tmp" "$PIDFILE"; exec /bin/sleep 30' & while [ ! -s "$PIDFILE" ]; do :; done; printf 'PTY_%s\n' 'SETSID_EXITING'; exit 9` + "\n"
		start := time.Now()
		if err := ptySess.WriteInput([]byte(cmdLine)); err != nil {
			cancel()
			t.Fatalf("WriteInput failed: %v", err)
		}

		frames := make(chan Frame, 128)
		go func() {
			defer close(frames)
			for {
				f, readErr := ptySess.ReadFrame()
				if readErr != nil {
					return
				}
				frames <- f
			}
		}()

		var out strings.Builder
		var exitPayload *ExitPayload
		deadline := time.NewTimer(1500 * time.Millisecond)
		defer deadline.Stop()

	loop:
		for {
			select {
			case f, ok := <-frames:
				if !ok {
					t.Fatalf("PTY stream closed before EXIT frame; output=%q", out.String())
				}
				switch f.Type {
				case FrameStdout:
					out.Write(f.Payload)
				case FrameExit:
					var ep ExitPayload
					if err := json.Unmarshal(f.Payload, &ep); err != nil {
						t.Fatalf("unmarshal EXIT: %v", err)
					}
					exitPayload = &ep
					break loop
				}
			case <-deadline.C:
				t.Fatalf("timed out waiting for PTY EXIT frame with setsid descendant; output=%q", out.String())
			}
		}
		elapsed := time.Since(start)

		setsidPID := readAndCleanupPIDFile(t, pidFile)

		if elapsed > 1500*time.Millisecond {
			t.Fatalf("PTY exit took %v with setsid descendant (want < 1.5s)", elapsed)
		}
		if exitPayload == nil || exitPayload.Code != 9 {
			t.Fatalf("EXIT payload = %+v, want code=9", exitPayload)
		}
		if !strings.Contains(out.String(), "PTY_SETSID_EXITING") {
			t.Fatalf("expected PTY_SETSID_EXITING in output, got %q", out.String())
		}
		// Prove the setsid grandchild was genuinely still alive (holding the slave
		// PTY fd open) when EXIT arrived.
		if killErr := unix.Kill(setsidPID, 0); killErr != nil {
			t.Fatalf("expected setsid descendant %d to still be alive, got %v", setsidPID, killErr)
		}

		// Graceful shutdown must complete promptly without deadlocking on s.wg.Wait().
		cancel()
		select {
		case serveErr := <-errCh:
			if serveErr != nil {
				t.Fatalf("Serve returned error on shutdown: %v", serveErr)
			}
		case <-time.After(1 * time.Second):
			t.Fatal("Serve deadlocked on shutdown after PTY with setsid descendant")
		}
	})

	t.Run("disconnect_and_shutdown_with_setsid_holding_slave_pty", func(t *testing.T) {
		workDir := t.TempDir()
		pidFile := filepath.Join(workDir, "pty-setsid-disc.pid")

		client, cancel, errCh := startTestServer(t, Config{
			KillGracePeriod: 100 * time.Millisecond,
			PipeDrainGrace:  80 * time.Millisecond,
		})

		ptySess, err := client.OpenPTY(Request{
			Shell: "/bin/sh",
			Cwd:   workDir,
			Env: []string{
				"SETSID_BIN=" + setsidPath,
				"PIDFILE=" + pidFile,
			},
		})
		if err != nil {
			cancel()
			t.Fatalf("OpenPTY failed: %v", err)
		}

		// Spawn a double-forked setsid descendant so it escapes PPID and SID,
		// keeping the slave PTY open even after disconnect.
		cmdLine := `("$SETSID_BIN" /bin/sh -c 'echo $$ > "$PIDFILE.tmp" && mv "$PIDFILE.tmp" "$PIDFILE"; exec /bin/sleep 30' &); while [ ! -s "$PIDFILE" ]; do :; done; printf 'READY_%s\n' 'TO_DISCONNECT'` + "\n"
		if err := ptySess.WriteInput([]byte(cmdLine)); err != nil {
			cancel()
			t.Fatalf("WriteInput failed: %v", err)
		}

		var out strings.Builder
		deadline := time.Now().Add(2 * time.Second)
		for time.Now().Before(deadline) && !strings.Contains(out.String(), "READY_TO_DISCONNECT") {
			_ = ptySess.Conn.SetReadDeadline(time.Now().Add(500 * time.Millisecond))
			f, readErr := ptySess.ReadFrame()
			if readErr != nil {
				cancel()
				t.Fatalf("ReadFrame failed before READY_TO_DISCONNECT: %v; output=%q", readErr, out.String())
			}
			if f.Type == FrameStdout {
				out.Write(f.Payload)
			}
		}
		if !strings.Contains(out.String(), "READY_TO_DISCONNECT") {
			cancel()
			t.Fatalf("did not see READY_TO_DISCONNECT; output=%q", out.String())
		}

		_ = readAndCleanupPIDFile(t, pidFile)

		// Disconnect client and cancel server; neither may hang.
		_ = ptySess.Close()
		waitForProcessGone(t, ptySess.PID, 2*time.Second)

		cancel()
		select {
		case serveErr := <-errCh:
			if serveErr != nil {
				t.Fatalf("Serve returned error on shutdown: %v", serveErr)
			}
		case <-time.After(1500 * time.Millisecond):
			t.Fatal("Serve deadlocked on shutdown after PTY disconnect with setsid descendant")
		}
	})
}
