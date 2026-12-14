package ptyserver

import (
	"bufio"
	"context"
	"encoding/json"
	"net"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestClampWindowSize(t *testing.T) {
	tests := []struct {
		name     string
		cols     int
		rows     int
		wantCols uint16
		wantRows uint16
	}{
		{"valid", 120, 40, 120, 40},
		{"zero_defaults", 0, 0, defaultCols, defaultRows},
		{"negative_defaults", -5, -1, defaultCols, defaultRows},
		{"too_large_clamped", 9999, 9999, maxCols, maxRows},
		{"min_bounds", 1, 1, 1, 1},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			gotCols, gotRows := ClampWindowSize(tc.cols, tc.rows)
			if gotCols != tc.wantCols || gotRows != tc.wantRows {
				t.Fatalf("ClampWindowSize(%d, %d) = (%d, %d), want (%d, %d)",
					tc.cols, tc.rows, gotCols, gotRows, tc.wantCols, tc.wantRows)
			}
		})
	}
}

func TestSplitValidUTF8(t *testing.T) {
	// "✓" is 0xE2 0x9C 0x93 (3 bytes)
	raw := []byte("hi\xe2\x9c")
	valid, rem := SplitValidUTF8(raw)
	if valid != "hi" {
		t.Fatalf("got valid %q, want %q", valid, "hi")
	}
	if len(rem) != 2 || rem[0] != 0xe2 || rem[1] != 0x9c {
		t.Fatalf("unexpected remainder: %x", rem)
	}

	// Complete the character on the next chunk.
	combined := append(rem, 0x93, '!')
	valid2, rem2 := SplitValidUTF8(combined)
	if valid2 != "✓!" {
		t.Fatalf("got valid2 %q, want %q", valid2, "✓!")
	}
	if len(rem2) != 0 {
		t.Fatalf("expected empty remainder, got %x", rem2)
	}
}

func TestAppendEnvDefault(t *testing.T) {
	base := []string{"PATH=/usr/bin", "LANG=en_US.UTF-8", "PAGER="}
	got := appendEnvDefault(base, "LANG", "C.UTF-8")
	if len(got) != 3 {
		t.Fatalf("expected existing non-empty LANG to be preserved, got %v", got)
	}
	got = appendEnvDefault(got, "PAGER", "less")
	if len(got) != 4 || got[3] != "PAGER=less" {
		t.Fatalf("expected PAGER=less to be appended when empty, got %v", got)
	}
}

func sendClientFrame(t *testing.T, conn net.Conn, frame ClientFrame) {
	t.Helper()
	b, err := json.Marshal(frame)
	if err != nil {
		t.Fatalf("marshal frame: %v", err)
	}
	b = append(b, '\n')
	if _, err := conn.Write(b); err != nil {
		t.Fatalf("write frame: %v", err)
	}
}

func TestPtyServerEndToEnd(t *testing.T) {
	t.Setenv("PAGER", "")
	t.Setenv("LANG", "")
	tmpDir := t.TempDir()
	sockPath := filepath.Join(tmpDir, "pty.sock")

	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	srv := NewServer(Config{
		Shell:   "/bin/sh",
		WorkDir: tmpDir,
	})
	errCh := make(chan error, 1)
	go func() {
		errCh <- srv.Serve(ctx, sockPath)
	}()

	// Wait for socket to be ready.
	var conn net.Conn
	var err error
	deadline := time.Now().Add(3 * time.Second)
	for time.Now().Before(deadline) {
		conn, err = net.Dial("unix", sockPath)
		if err == nil {
			break
		}
		time.Sleep(20 * time.Millisecond)
	}
	if err != nil {
		t.Fatalf("failed to dial pty.sock: %v", err)
	}
	defer func() { _ = conn.Close() }()

	frames := make(chan ServerFrame, 64)
	go func() {
		scanner := bufio.NewScanner(conn)
		scanner.Buffer(make([]byte, 4096), maxFrameBytes)
		for scanner.Scan() {
			var f ServerFrame
			if err := json.Unmarshal(scanner.Bytes(), &f); err == nil {
				frames <- f
			}
		}
		close(frames)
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
					t.Fatalf("frame stream closed before seeing %q; output so far: %q", substr, collected.String())
				}
				if f.Type == "output" {
					collected.WriteString(f.Data)
					if strings.Contains(collected.String(), substr) {
						return collected.String()
					}
				}
			case <-timer.C:
				t.Fatalf("timed out waiting for %q; output so far: %q", substr, collected.String())
			}
		}
	}

	// 1. Send resize frame (TIOCSWINSZ) and verify via stty size.
	sendClientFrame(t, conn, ClientFrame{Type: "resize", Cols: 120, Rows: 40})
	sendClientFrame(t, conn, ClientFrame{Type: "input", Data: "stty size\n"})
	waitForOutput("40 120", 3*time.Second)

	// 2. Verify interactive command execution and PTY defaults (TERM, PAGER, LANG).
	sendClientFrame(t, conn, ClientFrame{Type: "input", Data: "echo PTY_HELLO_449\n"})
	waitForOutput("PTY_HELLO_449", 3*time.Second)
	sendClientFrame(t, conn, ClientFrame{Type: "input", Data: "echo \"PTY_ENV:$TERM|$PAGER|$LANG\"\n"})
	waitForOutput("PTY_ENV:xterm-256color|less|C.UTF-8", 3*time.Second)

	// 3. Verify Ctrl-C (0x03) interrupts a blocking foreground command.
	sendClientFrame(t, conn, ClientFrame{Type: "input", Data: "sleep 30\n"})
	time.Sleep(150 * time.Millisecond)
	sendClientFrame(t, conn, ClientFrame{Type: "input", Data: "\x03"})
	sendClientFrame(t, conn, ClientFrame{Type: "input", Data: "echo AFTER_SIGINT\n"})
	waitForOutput("AFTER_SIGINT", 3*time.Second)

	// 4. Verify invalid frame type produces an error frame without breaking the session.
	sendClientFrame(t, conn, ClientFrame{Type: "bogus"})
	gotError := false
	errTimer := time.NewTimer(2 * time.Second)
	for !gotError {
		select {
		case f, ok := <-frames:
			if !ok {
				t.Fatal("stream closed waiting for error frame")
			}
			if f.Type == "error" && strings.Contains(f.Message, "unknown frame type") {
				gotError = true
			}
		case <-errTimer.C:
			t.Fatal("timed out waiting for error frame")
		}
	}
	errTimer.Stop()

	// 5. Exit the shell and verify we receive an exit frame with code 0.
	sendClientFrame(t, conn, ClientFrame{Type: "input", Data: "exit 0\n"})
	exitTimer := time.NewTimer(3 * time.Second)
	defer exitTimer.Stop()
	gotExit := false
	for !gotExit {
		select {
		case f, ok := <-frames:
			if !ok {
				t.Fatal("stream closed before receiving exit frame")
			}
			if f.Type == "exit" {
				if f.Code == nil || *f.Code != 0 {
					t.Fatalf("unexpected exit code: %v", f.Code)
				}
				gotExit = true
			}
		case <-exitTimer.C:
			t.Fatal("timed out waiting for exit frame")
		}
	}

	cancel()
	if err := <-errCh; err != nil {
		t.Fatalf("Serve returned error: %v", err)
	}
}
