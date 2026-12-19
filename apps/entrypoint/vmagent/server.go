package vmagent

import (
	"context"
	"encoding/json"
	"entrypoint/ptyserver"
	"entrypoint/submission"
	"errors"
	"fmt"
	"net"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"
	"syscall"
	"time"
)

const (
	defaultSnapshotRoot      = "/home"
	defaultExecTimeout       = 30 * time.Second
	defaultMaxExecTimeout    = 5 * time.Minute
	defaultMaxOutputBytes    = 1024 * 1024 // 1 MiB
	defaultMaxOutputBytesCap = 1024 * 1024 // 1 MiB
	defaultKillGracePeriod   = 500 * time.Millisecond
	defaultPipeDrainGrace    = 100 * time.Millisecond
	systemdCheckTimeout      = 2 * time.Second
)

// VerifyExecEnv returns the hardened clean environment used for every `verify`
// RPC invocation (parity with #601). Go's os/exec passes ONLY this slice when
// cmd.Env is non-nil, guaranteeing zero inheritance of untrusted guest/host
// variables such as ENV, BASH_ENV, LD_PRELOAD, LD_LIBRARY_PATH, CDPATH,
// PYTHONPATH, OPENSSL_CONF, or OPENSSL_MODULES.
func VerifyExecEnv() []string {
	return []string{
		"PATH=/usr/sbin:/usr/bin:/sbin:/bin",
		"HOME=/root",
		"TERM=xterm-256color",
		"PYTHONNOUSERSITE=1",
		"PYTHONSAFEPATH=1",
	}
}

// Config configures a vm-agent Server.
type Config struct {
	// VerifyShell is the trusted shell binary invoked by the `verify` RPC.
	// Defaults to DefaultVerifyShell ("/.easyshell-ro/busybox").
	VerifyShell string

	// VerifyShellArgs are the arguments passed to VerifyShell.
	// Defaults to DefaultVerifyShellArgs (["sh", "-s"]) when nil.
	VerifyShellArgs []string

	// SnapshotRoot is the default root directory for the `snapshot` RPC.
	// Defaults to "/home".
	SnapshotRoot string

	// DefaultExecTimeout is applied when exec/verify requests omit timeout_ms.
	// Defaults to 30s.
	DefaultExecTimeout time.Duration

	// MaxExecTimeout caps timeout_ms for exec/verify requests.
	// Defaults to 5m.
	MaxExecTimeout time.Duration

	// DefaultMaxOutputBytes is applied when exec/verify omit max_output_bytes.
	// Defaults to 1 MiB.
	DefaultMaxOutputBytes int

	// MaxOutputBytesCap caps max_output_bytes for exec/verify requests.
	// Defaults to 1 MiB.
	MaxOutputBytesCap int

	// KillGracePeriod is the SIGTERM -> SIGKILL grace window when terminating
	// a PTY child process group on disconnect or server shutdown.
	// Defaults to 500ms.
	KillGracePeriod time.Duration

	// PipeDrainGrace is the maximum duration to continue draining stdout/stderr
	// pipes or PTY master output after the direct child process has exited
	// before force-closing the read ends. This bounds post-exit drain when a
	// setsid descendant still holds inherited descriptors open.
	// Defaults to 100ms.
	PipeDrainGrace time.Duration

	// SystemdStateFunc overrides systemd readiness probing for deterministic tests.
	// When booted is false, systemd_state is omitted and ready is true.
	SystemdStateFunc func(ctx context.Context) (state string, booted bool)
}

func (c Config) withDefaults() Config {
	if c.VerifyShell == "" {
		c.VerifyShell = DefaultVerifyShell
	}
	if c.VerifyShellArgs == nil {
		c.VerifyShellArgs = append([]string(nil), DefaultVerifyShellArgs...)
	} else {
		c.VerifyShellArgs = append([]string(nil), c.VerifyShellArgs...)
	}
	if c.SnapshotRoot == "" {
		c.SnapshotRoot = defaultSnapshotRoot
	}
	if c.DefaultExecTimeout <= 0 {
		c.DefaultExecTimeout = defaultExecTimeout
	}
	if c.MaxExecTimeout <= 0 {
		c.MaxExecTimeout = defaultMaxExecTimeout
	}
	if c.DefaultExecTimeout > c.MaxExecTimeout {
		c.DefaultExecTimeout = c.MaxExecTimeout
	}
	if c.DefaultMaxOutputBytes <= 0 {
		c.DefaultMaxOutputBytes = defaultMaxOutputBytes
	}
	if c.MaxOutputBytesCap <= 0 {
		c.MaxOutputBytesCap = defaultMaxOutputBytesCap
	}
	if c.DefaultMaxOutputBytes > c.MaxOutputBytesCap {
		c.DefaultMaxOutputBytes = c.MaxOutputBytesCap
	}
	if c.KillGracePeriod <= 0 {
		c.KillGracePeriod = defaultKillGracePeriod
	}
	if c.PipeDrainGrace <= 0 {
		c.PipeDrainGrace = defaultPipeDrainGrace
	}
	if c.SystemdStateFunc == nil {
		c.SystemdStateFunc = detectSystemdState
	}
	return c
}

// Server is the guest-side vm-agent RPC daemon serving one RPC stream per
// accepted connection over AF_VSOCK (or Unix sockets for CI/local testing).
type Server struct {
	cfg       Config
	startedAt time.Time

	wg sync.WaitGroup
}

// NewServer constructs a vm-agent Server with defaults applied to cfg.
func NewServer(cfg Config) *Server {
	return &Server{
		cfg:       cfg.withDefaults(),
		startedAt: time.Now(),
	}
}

// Serve binds listenAddr (vsock:// or unix://) and serves connections until
// ctx is cancelled, then waits for all active RPCs and child process groups
// to terminate and be reaped before returning.
func (s *Server) Serve(ctx context.Context, listenAddr string) error {
	ln, err := Listen(listenAddr)
	if err != nil {
		return err
	}
	return s.ServeListener(ctx, ln)
}

// ServeListener serves connections on an already-bound net.Listener until ctx
// is cancelled, then closes the listener and waits for active handlers to exit.
func (s *Server) ServeListener(ctx context.Context, ln net.Listener) error {
	serveCtx, cancel := context.WithCancel(ctx)
	defer cancel()

	var closeOnce sync.Once
	closeListener := func() {
		closeOnce.Do(func() {
			_ = ln.Close()
		})
	}
	defer closeListener()

	go func() {
		<-serveCtx.Done()
		closeListener()
	}()

	var serveErr error
	for {
		conn, err := ln.Accept()
		if err != nil {
			if serveCtx.Err() != nil || errors.Is(err, net.ErrClosed) {
				break
			}
			serveErr = err
			break
		}

		s.wg.Add(1)
		go func(c net.Conn) {
			defer s.wg.Done()
			s.handleConn(serveCtx, c)
		}(conn)
	}

	cancel()
	s.wg.Wait()
	return serveErr
}

// isAllowedRemoteAddr enforces the host-only AF_VSOCK peer invariant as
// defense-in-depth at the RPC handler boundary (in addition to
// vsockListener.Accept). Non-vsock transports (e.g. Unix sockets for tests)
// are unaffected.
func isAllowedRemoteAddr(addr net.Addr) bool {
	switch a := addr.(type) {
	case VsockAddr:
		return a.CID == VsockCIDHost
	case *VsockAddr:
		return a != nil && a.CID == VsockCIDHost
	default:
		return true
	}
}

func (s *Server) handleConn(ctx context.Context, conn net.Conn) {
	defer func() { _ = conn.Close() }()

	if !isAllowedRemoteAddr(conn.RemoteAddr()) {
		return
	}

	fw := newFrameWriter(conn)

	stopWake := context.AfterFunc(ctx, func() {
		_ = conn.SetReadDeadline(time.Now())
	})
	frame, err := ReadFrame(conn)
	if !stopWake() {
		// Server context was cancelled while waiting for REQ; abort promptly.
		return
	}
	if err != nil {
		if errors.Is(err, ErrFrameTooLarge) {
			_ = fw.WriteJSON(FrameResp, Response{
				OK:        false,
				Error:     err.Error(),
				ErrorCode: "frame_too_large",
			})
		} else if errors.Is(err, ErrUnknownFrameType) || errors.Is(err, ErrInvalidFrame) {
			_ = fw.WriteJSON(FrameResp, Response{
				OK:        false,
				Error:     err.Error(),
				ErrorCode: "invalid_frame",
			})
		}
		return
	}

	if frame.Type != FrameReq {
		_ = fw.WriteJSON(FrameResp, Response{
			OK:        false,
			Error:     fmt.Sprintf("expected REQ (0x01) as first frame, got %s", frame.Type),
			ErrorCode: "invalid_frame",
		})
		return
	}

	var req Request
	if err := json.Unmarshal(frame.Payload, &req); err != nil {
		_ = fw.WriteJSON(FrameResp, Response{
			OK:        false,
			Error:     "invalid request JSON: " + err.Error(),
			ErrorCode: "invalid_request",
		})
		return
	}

	switch req.Op {
	case "health":
		s.handleHealth(ctx, fw)
	case "pty":
		s.handlePTY(ctx, conn, fw, req)
	case "exec":
		s.handleExec(ctx, conn, fw, req)
	case "verify":
		s.handleVerify(ctx, conn, fw, req)
	case "snapshot":
		s.handleSnapshot(fw, req)
	default:
		_ = fw.WriteJSON(FrameResp, Response{
			OK:        false,
			Error:     fmt.Sprintf("unknown operation %q", req.Op),
			ErrorCode: "unknown_op",
		})
	}
}

func (s *Server) handleHealth(ctx context.Context, fw *frameWriter) {
	probeCtx, cancel := context.WithTimeout(ctx, systemdCheckTimeout)
	defer cancel()

	state, booted := s.cfg.SystemdStateFunc(probeCtx)
	ready := true
	if booted {
		ready = state == "running" || state == "degraded"
	} else {
		state = ""
	}

	uptimeMs := time.Since(s.startedAt).Milliseconds()
	if uptimeMs < 0 {
		uptimeMs = 0
	}

	_ = fw.WriteJSON(FrameResp, Response{
		OK:           true,
		AgentVersion: AgentVersion,
		PID:          os.Getpid(),
		UptimeMs:     uptimeMs,
		SystemdState: state,
		Ready:        &ready,
	})
}

func detectSystemdState(ctx context.Context) (string, bool) {
	// Official sd_booted(3) check: /run/systemd/system exists only when PID 1 is systemd.
	info, err := os.Stat("/run/systemd/system")
	if err != nil || !info.IsDir() {
		return "", false
	}

	systemctlPath, err := exec.LookPath("systemctl")
	if err != nil {
		return "", false
	}

	cmd := exec.CommandContext(ctx, systemctlPath, "is-system-running")
	out, _ := cmd.Output()
	state := strings.TrimSpace(string(out))
	if state == "" {
		return "unknown", true
	}
	return state, true
}

func (s *Server) handlePTY(ctx context.Context, conn net.Conn, fw *frameWriter, req Request) {
	shellPath := pickShell(req.Shell)
	cols, rows := ptyserver.ClampWindowSize(req.Cols, req.Rows)

	term := req.Term
	if term == "" {
		term = "xterm-256color"
	}

	cwd := pickWorkDir(req.Cwd)

	cmd := exec.Command(shellPath)
	// Standard POSIX login-shell argv[0] convention (e.g. "-bash", "-sh").
	cmd.Args = []string{"-" + filepath.Base(shellPath)}
	if cwd != "" {
		cmd.Dir = cwd
	}

	env := append([]string(nil), os.Environ()...)
	env = setEnvVar(env, "TERM", term)
	env = setEnvVar(env, "COLORTERM", "truecolor")
	env = setEnvDefault(env, "LANG", "C.UTF-8")
	env = setEnvDefault(env, "PAGER", "less")
	if cwd != "" {
		env = setEnvDefault(env, "HOME", cwd)
	}
	env = append(env, req.Env...)
	cmd.Env = env

	ptmx, err := startPTY(cmd, cols, rows, req.UID, req.GID)
	if err != nil {
		_ = fw.WriteJSON(FrameResp, Response{
			OK:        false,
			Error:     err.Error(),
			ErrorCode: "spawn_failed",
		})
		return
	}

	pgid := cmd.Process.Pid
	var closePtmxOnce sync.Once
	closePtmx := func() {
		closePtmxOnce.Do(func() {
			_ = ptmx.Close()
		})
	}
	defer closePtmx()

	if err := fw.WriteJSON(FrameResp, Response{
		OK:  true,
		PID: pgid,
	}); err != nil {
		_ = s.terminatePTYSession(ptmx, pgid, nil, closePtmx)
		_ = cmd.Wait()
		return
	}

	clientDisconnected := make(chan struct{})
	var discOnce sync.Once
	markDisconnected := func() {
		discOnce.Do(func() {
			close(clientDisconnected)
		})
	}

	ptyReadDone := make(chan struct{})
	go func() {
		defer close(ptyReadDone)
		buf := make([]byte, StreamChunkSize)
		for {
			n, readErr := ptmx.Read(buf)
			if n > 0 {
				if writeErr := fw.WriteFrame(FrameStdout, buf[:n]); writeErr != nil {
					markDisconnected()
					return
				}
			}
			if readErr != nil {
				return
			}
		}
	}()

	connReadDone := make(chan struct{})
	go func() {
		defer close(connReadDone)
		for {
			frame, readErr := ReadFrame(conn)
			if readErr != nil {
				markDisconnected()
				return
			}
			switch frame.Type {
			case FrameStdin:
				if len(frame.Payload) > 0 {
					if _, writeErr := ptmx.Write(frame.Payload); writeErr != nil {
						return
					}
				}
			case FrameResize:
				var rs ResizePayload
				if jsonErr := json.Unmarshal(frame.Payload, &rs); jsonErr == nil {
					c, r := ptyserver.ClampWindowSize(rs.Cols, rs.Rows)
					_ = resizePTY(ptmx, c, r)
				}
			case FrameEOF:
				// No-op for interactive PTY; closing the connection terminates the PTY.
			default:
				markDisconnected()
				return
			}
		}
	}()

	waitCh := make(chan error, 1)
	go func() {
		waitCh <- cmd.Wait()
	}()

	var (
		waitErr error
		aborted bool
	)

	select {
	case waitErr = <-waitCh:
		// Child exited cleanly; terminate any lingering background descendants
		// in its PTY session so ptmx drains to EOF without hanging.
		killPTYSession(ptmx, pgid, syscall.SIGKILL)
	case <-clientDisconnected:
		aborted = true
		waitErr = s.terminatePTYSession(ptmx, pgid, waitCh, closePtmx)
	case <-ctx.Done():
		aborted = true
		waitErr = s.terminatePTYSession(ptmx, pgid, waitCh, closePtmx)
	}

	// Wait for PTY output reader to finish draining buffered output before EXIT,
	// bounded by PipeDrainGrace so a setsid descendant keeping the slave PTY
	// open cannot block RPC completion or graceful shutdown indefinitely (#618).
	if aborted {
		_ = conn.SetWriteDeadline(time.Now())
		closePtmx()
		<-ptyReadDone
	} else {
		drainTimer := time.NewTimer(s.cfg.PipeDrainGrace)
		select {
		case <-ptyReadDone:
			drainTimer.Stop()
		case <-drainTimer.C:
			closePtmx()
			<-ptyReadDone
		case <-clientDisconnected:
			drainTimer.Stop()
			aborted = true
			_ = conn.SetWriteDeadline(time.Now())
			closePtmx()
			<-ptyReadDone
		case <-ctx.Done():
			drainTimer.Stop()
			aborted = true
			_ = conn.SetWriteDeadline(time.Now())
			closePtmx()
			<-ptyReadDone
		}
	}
	closePtmx()

	if !aborted {
		code, sigName := extractExitStatus(waitErr)
		_ = fw.WriteJSON(FrameExit, ExitPayload{
			Code:   code,
			Signal: sigName,
		})
	}

	_ = conn.SetReadDeadline(time.Now())
	<-connReadDone
}

// terminatePTYSession sends SIGTERM to the entire PTY session (leader pgrp,
// foreground pgrp, job-control descendants, and still-attached child trees),
// waits up to KillGracePeriod for waitCh, and escalates to SIGKILL if still alive.
func (s *Server) terminatePTYSession(ptmx *os.File, sid int, waitCh <-chan error, closePtmx func()) error {
	killPTYSessionTree(ptmx, sid, syscall.SIGTERM)
	if waitCh == nil {
		killPTYSessionTree(ptmx, sid, syscall.SIGKILL)
		closePtmx()
		return nil
	}

	timer := time.NewTimer(s.cfg.KillGracePeriod)
	defer timer.Stop()

	select {
	case err := <-waitCh:
		killPTYSession(ptmx, sid, syscall.SIGKILL)
		closePtmx()
		return err
	case <-timer.C:
		killPTYSessionTree(ptmx, sid, syscall.SIGKILL)
		closePtmx()
		return <-waitCh
	}
}

func (s *Server) handleExec(ctx context.Context, conn net.Conn, fw *frameWriter, req Request) {
	if req.Command == "" {
		_ = fw.WriteJSON(FrameResp, Response{
			OK:        false,
			Error:     "exec requires non-empty command",
			ErrorCode: "invalid_request",
		})
		return
	}

	env := append([]string(nil), os.Environ()...)
	env = append(env, req.Env...)

	s.runCommand(ctx, conn, fw, runCmdOptions{
		Command:        req.Command,
		Args:           req.Args,
		Cwd:            pickWorkDir(req.Cwd),
		Env:            env,
		UID:            req.UID,
		GID:            req.GID,
		Timeout:        s.clampTimeout(req.TimeoutMs),
		MaxOutputBytes: s.clampMaxOutput(req.MaxOutputBytes),
		CloseStdin:     req.CloseStdin,
	})
}

func (s *Server) handleVerify(ctx context.Context, conn net.Conn, fw *frameWriter, req Request) {
	// Security invariant (#601 parity):
	// - Binary and args come strictly from server-configured trusted shell (-verify-shell).
	// - verify_script is streamed over STDIN frames directly into child stdin and NEVER written to disk.
	// - Environment is strictly VerifyExecEnv() with zero inheritance of os.Environ() or req.Env.
	s.runCommand(ctx, conn, fw, runCmdOptions{
		Command:        s.cfg.VerifyShell,
		Args:           append([]string(nil), s.cfg.VerifyShellArgs...),
		Cwd:            pickWorkDir(req.Cwd),
		Env:            VerifyExecEnv(),
		UID:            nil, // verify always executes as the agent's trusted user
		GID:            nil,
		Timeout:        s.clampTimeout(req.TimeoutMs),
		MaxOutputBytes: s.clampMaxOutput(req.MaxOutputBytes),
		CloseStdin:     false,
	})
}

type runCmdOptions struct {
	Command        string
	Args           []string
	Cwd            string
	Env            []string
	UID            *uint32
	GID            *uint32
	Timeout        time.Duration
	MaxOutputBytes int
	CloseStdin     bool
}

func (s *Server) runCommand(ctx context.Context, conn net.Conn, fw *frameWriter, opts runCmdOptions) {
	cmd := exec.Command(opts.Command, opts.Args...)
	if opts.Cwd != "" {
		cmd.Dir = opts.Cwd
	}
	cmd.Env = opts.Env
	configureExecProcAttr(cmd, opts.UID, opts.GID)

	var (
		stdinR *os.File
		stdinW *os.File
		err    error
	)
	if !opts.CloseStdin {
		stdinR, stdinW, err = os.Pipe()
		if err != nil {
			_ = fw.WriteJSON(FrameResp, Response{
				OK:        false,
				Error:     "create stdin pipe: " + err.Error(),
				ErrorCode: "spawn_failed",
			})
			return
		}
		cmd.Stdin = stdinR
	}

	stdoutR, stdoutW, err := os.Pipe()
	if err != nil {
		closeFiles(stdinR, stdinW)
		_ = fw.WriteJSON(FrameResp, Response{
			OK:        false,
			Error:     "create stdout pipe: " + err.Error(),
			ErrorCode: "spawn_failed",
		})
		return
	}
	cmd.Stdout = stdoutW

	stderrR, stderrW, err := os.Pipe()
	if err != nil {
		closeFiles(stdinR, stdinW, stdoutR, stdoutW)
		_ = fw.WriteJSON(FrameResp, Response{
			OK:        false,
			Error:     "create stderr pipe: " + err.Error(),
			ErrorCode: "spawn_failed",
		})
		return
	}
	cmd.Stderr = stderrW

	if err := cmd.Start(); err != nil {
		closeFiles(stdinR, stdinW, stdoutR, stdoutW, stderrR, stderrW)
		_ = fw.WriteJSON(FrameResp, Response{
			OK:        false,
			Error:     err.Error(),
			ErrorCode: "spawn_failed",
		})
		return
	}

	// Close child ends of the pipes in the parent immediately after fork/exec.
	closeFiles(stdinR, stdoutW, stderrW)

	pgid := cmd.Process.Pid
	var closeStdinOnce sync.Once
	closeStdin := func() {
		closeStdinOnce.Do(func() {
			if stdinW != nil {
				_ = stdinW.Close()
			}
		})
	}
	defer closeStdin()

	if err := fw.WriteJSON(FrameResp, Response{
		OK:  true,
		PID: pgid,
	}); err != nil {
		killProcessGroup(pgid, syscall.SIGKILL)
		closeStdin()
		closeFiles(stdoutR, stderrR)
		_ = cmd.Wait()
		return
	}

	truncatedCh := make(chan struct{})
	var truncOnce sync.Once
	limiter := &outputLimiter{
		remaining: int64(opts.MaxOutputBytes),
		onTruncate: func() {
			truncOnce.Do(func() {
				close(truncatedCh)
			})
		},
	}

	clientDisconnected := make(chan struct{})
	var discOnce sync.Once
	markDisconnected := func() {
		discOnce.Do(func() {
			close(clientDisconnected)
		})
	}

	stdinDone := make(chan struct{})
	if opts.CloseStdin {
		close(stdinDone)
	} else {
		go func() {
			defer close(stdinDone)
			defer closeStdin()
			pipeBroken := false
			for {
				frame, readErr := ReadFrame(conn)
				if readErr != nil {
					markDisconnected()
					return
				}
				switch frame.Type {
				case FrameStdin:
					if !pipeBroken && len(frame.Payload) > 0 {
						if _, writeErr := stdinW.Write(frame.Payload); writeErr != nil {
							pipeBroken = true
							closeStdin()
						}
					}
				case FrameEOF:
					closeStdin()
					return
				default:
					markDisconnected()
					return
				}
			}
		}()
	}

	var (
		closeStdoutOnce sync.Once
		closeStderrOnce sync.Once
	)
	closeStdoutR := func() {
		closeStdoutOnce.Do(func() {
			_ = stdoutR.Close()
		})
	}
	closeStderrR := func() {
		closeStderrOnce.Do(func() {
			_ = stderrR.Close()
		})
	}

	var ioWG sync.WaitGroup
	streamPipe := func(r *os.File, closeR func(), ft FrameType) {
		defer ioWG.Done()
		defer closeR()
		buf := make([]byte, StreamChunkSize)
		for {
			n, readErr := r.Read(buf)
			if n > 0 {
				allowed, hitLimit := limiter.Take(buf[:n])
				if len(allowed) > 0 {
					if writeErr := fw.WriteFrame(ft, allowed); writeErr != nil {
						markDisconnected()
						return
					}
				}
				if hitLimit {
					return
				}
			}
			if readErr != nil {
				return
			}
		}
	}

	ioWG.Add(2)
	go streamPipe(stdoutR, closeStdoutR, FrameStdout)
	go streamPipe(stderrR, closeStderrR, FrameStderr)

	waitCh := make(chan error, 1)
	go func() {
		waitCh <- cmd.Wait()
	}()

	timer := time.NewTimer(opts.Timeout)
	defer timer.Stop()

	var (
		waitErr  error
		timedOut bool
		aborted  bool
	)

	select {
	case waitErr = <-waitCh:
		// Kill any orphaned background descendants in -pgid so stdout/stderr pipes hit EOF.
		killProcessGroup(pgid, syscall.SIGKILL)
	case <-timer.C:
		timedOut = true
		killProcessTree(pgid, syscall.SIGKILL)
		waitErr = <-waitCh
	case <-truncatedCh:
		killProcessTree(pgid, syscall.SIGKILL)
		waitErr = <-waitCh
	case <-clientDisconnected:
		aborted = true
		killProcessTree(pgid, syscall.SIGKILL)
		waitErr = <-waitCh
	case <-ctx.Done():
		aborted = true
		killProcessTree(pgid, syscall.SIGKILL)
		waitErr = <-waitCh
	}

	closeStdin()

	// Wait for stdout/stderr readers to drain buffered output prior to EXIT,
	// bounded by PipeDrainGrace so a setsid descendant holding inherited pipe
	// write ends open cannot hang the RPC or server shutdown indefinitely (#618).
	ioDone := make(chan struct{})
	go func() {
		ioWG.Wait()
		close(ioDone)
	}()

	if aborted {
		_ = conn.SetWriteDeadline(time.Now())
		closeStdoutR()
		closeStderrR()
		<-ioDone
	} else {
		drainTimer := time.NewTimer(s.cfg.PipeDrainGrace)
		select {
		case <-ioDone:
			drainTimer.Stop()
		case <-drainTimer.C:
			closeStdoutR()
			closeStderrR()
			<-ioDone
		case <-clientDisconnected:
			drainTimer.Stop()
			aborted = true
			_ = conn.SetWriteDeadline(time.Now())
			closeStdoutR()
			closeStderrR()
			<-ioDone
		case <-ctx.Done():
			drainTimer.Stop()
			aborted = true
			_ = conn.SetWriteDeadline(time.Now())
			closeStdoutR()
			closeStderrR()
			<-ioDone
		}
	}
	closeStdoutR()
	closeStderrR()

	if !aborted {
		code, sigName := extractExitStatus(waitErr)
		_ = fw.WriteJSON(FrameExit, ExitPayload{
			Code:      code,
			Signal:    sigName,
			TimedOut:  timedOut,
			Truncated: limiter.Truncated(),
		})
	}

	if !opts.CloseStdin {
		_ = conn.SetReadDeadline(time.Now())
	}
	<-stdinDone
}

func (s *Server) handleSnapshot(fw *frameWriter, req Request) {
	targetRoot := s.cfg.SnapshotRoot
	if req.Path != "" {
		cleanPath, err := validateSnapshotPath(req.Path)
		if err != nil {
			_ = fw.WriteJSON(FrameResp, Response{
				OK:        false,
				Error:     err.Error(),
				ErrorCode: "invalid_path",
			})
			return
		}
		targetRoot = cleanPath
	}

	maxBytes := submission.DefaultMaxSnapshotBytes
	if req.MaxBytes < 0 {
		_ = fw.WriteJSON(FrameResp, Response{
			OK:        false,
			Error:     "snapshot max_bytes must be non-negative",
			ErrorCode: "invalid_request",
		})
		return
	}
	if req.MaxBytes > 0 && req.MaxBytes < maxBytes {
		maxBytes = req.MaxBytes
	}

	fsMap, rawBytes, err := snapshotDirSafe(targetRoot, maxBytes)
	if err != nil {
		if errors.Is(err, submission.ErrSnapshotTooLarge) {
			_ = fw.WriteJSON(FrameResp, Response{
				OK:        false,
				Error:     err.Error(),
				ErrorCode: "snapshot_too_large",
			})
			return
		}
		_ = fw.WriteJSON(FrameResp, Response{
			OK:        false,
			Error:     err.Error(),
			ErrorCode: "snapshot_failed",
		})
		return
	}

	encodedMap, err := json.Marshal(fsMap)
	if err != nil {
		_ = fw.WriteJSON(FrameResp, Response{
			OK:        false,
			Error:     "marshal snapshot: " + err.Error(),
			ErrorCode: "snapshot_failed",
		})
		return
	}
	if int64(len(encodedMap)) > maxBytes {
		_ = fw.WriteJSON(FrameResp, Response{
			OK:        false,
			Error:     submission.ErrSnapshotTooLarge.Error(),
			ErrorCode: "snapshot_too_large",
		})
		return
	}

	resp := Response{
		OK:        true,
		Snapshot:  string(encodedMap),
		FileCount: len(fsMap),
		RawBytes:  rawBytes,
	}
	respBytes, err := json.Marshal(resp)
	if err != nil {
		_ = fw.WriteJSON(FrameResp, Response{
			OK:        false,
			Error:     "marshal response: " + err.Error(),
			ErrorCode: "snapshot_failed",
		})
		return
	}
	if uint64(len(respBytes)) > uint64(MaxFramePayloadBytes) {
		_ = fw.WriteJSON(FrameResp, Response{
			OK:        false,
			Error:     submission.ErrSnapshotTooLarge.Error(),
			ErrorCode: "snapshot_too_large",
		})
		return
	}

	_ = fw.WriteFrame(FrameResp, respBytes)
}

func validateSnapshotPath(raw string) (string, error) {
	if strings.ContainsRune(raw, '\x00') {
		return "", errors.New("invalid snapshot path: contains NUL byte")
	}
	if !filepath.IsAbs(raw) {
		return "", fmt.Errorf("invalid snapshot path %q: must be absolute", raw)
	}
	for _, seg := range strings.Split(raw, "/") {
		if seg == ".." {
			return "", fmt.Errorf("invalid snapshot path %q: path traversal not allowed", raw)
		}
	}
	return filepath.Clean(raw), nil
}

func (s *Server) clampTimeout(ms int) time.Duration {
	if ms <= 0 {
		return s.cfg.DefaultExecTimeout
	}
	d := time.Duration(ms) * time.Millisecond
	if d > s.cfg.MaxExecTimeout {
		return s.cfg.MaxExecTimeout
	}
	return d
}

func (s *Server) clampMaxOutput(n int) int {
	if n <= 0 {
		return s.cfg.DefaultMaxOutputBytes
	}
	if n > s.cfg.MaxOutputBytesCap {
		return s.cfg.MaxOutputBytesCap
	}
	return n
}

type outputLimiter struct {
	mu         sync.Mutex
	remaining  int64
	truncated  bool
	onTruncate func()
}

func (l *outputLimiter) Take(chunk []byte) ([]byte, bool) {
	l.mu.Lock()
	defer l.mu.Unlock()

	if l.truncated {
		return nil, true
	}
	if int64(len(chunk)) <= l.remaining {
		l.remaining -= int64(len(chunk))
		return chunk, false
	}

	allowed := chunk[:l.remaining]
	l.remaining = 0
	l.truncated = true
	if l.onTruncate != nil {
		l.onTruncate()
	}
	return allowed, true
}

func (l *outputLimiter) Truncated() bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.truncated
}

func pickShell(override string) string {
	if override != "" {
		return override
	}
	for _, candidate := range []string{"/bin/bash", "/usr/bin/bash", "/bin/sh"} {
		if info, err := os.Stat(candidate); err == nil && !info.IsDir() {
			return candidate
		}
	}
	return "sh"
}

func pickWorkDir(override string) string {
	if override != "" {
		return override
	}
	if info, err := os.Lstat("/home"); err == nil && info.IsDir() {
		return "/home"
	}
	return ""
}

func setEnvVar(env []string, key, value string) []string {
	prefix := key + "="
	for i, entry := range env {
		if strings.HasPrefix(entry, prefix) {
			env[i] = prefix + value
			return env
		}
	}
	return append(env, prefix+value)
}

func setEnvDefault(env []string, key, value string) []string {
	prefix := key + "="
	for _, entry := range env {
		if strings.HasPrefix(entry, prefix) && len(entry) > len(prefix) {
			return env
		}
	}
	return append(env, prefix+value)
}

func closeFiles(files ...*os.File) {
	for _, f := range files {
		if f != nil {
			_ = f.Close()
		}
	}
}
