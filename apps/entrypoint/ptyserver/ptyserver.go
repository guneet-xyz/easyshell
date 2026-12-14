package ptyserver

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"
	"unicode/utf8"

	"github.com/creack/pty"
)

const (
	// DefaultSocketPath is the Unix socket path exposed inside session containers.
	DefaultSocketPath = "/tmp/easyshell/pty.sock"

	minCols = 1
	maxCols = 500
	minRows = 1
	maxRows = 200

	defaultCols = 80
	defaultRows = 24

	maxFrameBytes    = 128 * 1024
	maxScrollbackLen = 16 * 1024
)

// ClientFrame is a JSON message sent from the runner/browser to the PTY server.
type ClientFrame struct {
	Type string `json:"type"`
	Data string `json:"data,omitempty"`
	Cols int    `json:"cols,omitempty"`
	Rows int    `json:"rows,omitempty"`
}

// ServerFrame is a JSON message sent from the PTY server to the runner/browser.
type ServerFrame struct {
	Type    string `json:"type"`
	Data    string `json:"data,omitempty"`
	Code    *int   `json:"code,omitempty"`
	Message string `json:"message,omitempty"`
}

// Config configures a PTY Server instance.
type Config struct {
	// Shell overrides the default shell binary (/bin/bash if present, else /bin/sh).
	Shell string
	// WorkDir overrides the working directory (defaults to /home when present).
	WorkDir string
	// ExtraEnv appends environment variables for the spawned shell.
	ExtraEnv []string
}

// Server hosts a single interactive PTY shell per container over a Unix socket.
// Clients speak newline-delimited JSON frames (input, resize, output, exit, error).
type Server struct {
	cfg Config

	mu         sync.Mutex
	writeMu    sync.Mutex
	ptmx       *os.File
	cmd        *exec.Cmd
	activeConn net.Conn
	scrollback []byte
	closed     bool
}

// NewServer constructs a PTY Server with the given configuration.
func NewServer(cfg Config) *Server {
	return &Server{cfg: cfg}
}

// ClampWindowSize bounds terminal dimensions to safe uint16 PTY limits.
func ClampWindowSize(cols, rows int) (uint16, uint16) {
	if cols < minCols {
		cols = defaultCols
	} else if cols > maxCols {
		cols = maxCols
	}
	if rows < minRows {
		rows = defaultRows
	} else if rows > maxRows {
		rows = maxRows
	}
	return uint16(cols), uint16(rows)
}

// SplitValidUTF8 separates valid leading UTF-8 bytes from up to 3 trailing
// incomplete multi-byte rune bytes so streaming reads never split a character.
func SplitValidUTF8(buf []byte) (string, []byte) {
	if len(buf) == 0 {
		return "", nil
	}
	// Check up to the last utf8.UTFMax-1 bytes for an incomplete UTF-8 start byte.
	cut := len(buf)
	maxLookback := utf8.UTFMax - 1
	if maxLookback > len(buf) {
		maxLookback = len(buf)
	}
	for i := 1; i <= maxLookback; i++ {
		idx := len(buf) - i
		b := buf[idx]
		// Continuation byte (10xxxxxx): keep walking back to find leading byte.
		if b&0xC0 == 0x80 {
			continue
		}
		// ASCII byte: nothing trailing is incomplete before this byte.
		if b < utf8.RuneSelf {
			break
		}
		// Leading byte of a multi-byte sequence: check if it is complete.
		if !utf8.FullRune(buf[idx:]) {
			cut = idx
		}
		break
	}
	var rem []byte
	if cut < len(buf) {
		rem = append([]byte(nil), buf[cut:]...)
	}
	return string(buf[:cut]), rem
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
	if info, err := os.Stat("/home"); err == nil && info.IsDir() {
		return "/home"
	}
	return ""
}

// Serve listens on socketPath until ctx is canceled.
func (s *Server) Serve(ctx context.Context, socketPath string) error {
	if dir := filepath.Dir(socketPath); dir != "" && dir != "." {
		if err := os.MkdirAll(dir, 0o755); err != nil {
			return fmt.Errorf("mkdir %s: %w", dir, err)
		}
	}
	if _, err := os.Stat(socketPath); err == nil {
		_ = os.Remove(socketPath)
	}

	ln, err := net.Listen("unix", socketPath)
	if err != nil {
		return fmt.Errorf("listen unix %s: %w", socketPath, err)
	}
	return s.ServeListener(ctx, ln)
}

// ServeListener serves PTY connections on an already-bound net.Listener.
func (s *Server) ServeListener(ctx context.Context, ln net.Listener) error {
	defer func() {
		_ = ln.Close()
		s.Close()
	}()

	go func() {
		<-ctx.Done()
		_ = ln.Close()
	}()

	for {
		conn, err := ln.Accept()
		if err != nil {
			if ctx.Err() != nil || errors.Is(err, net.ErrClosed) {
				return nil
			}
			return err
		}
		go s.handleConn(conn)
	}
}

// Close shuts down any active shell process and client connection.
func (s *Server) Close() {
	s.mu.Lock()
	s.closed = true
	conn := s.activeConn
	s.activeConn = nil
	ptmx := s.ptmx
	s.ptmx = nil
	cmd := s.cmd
	s.cmd = nil
	s.mu.Unlock()

	if conn != nil {
		_ = conn.Close()
	}
	if ptmx != nil {
		_ = ptmx.Close()
	}
	if cmd != nil && cmd.Process != nil {
		_ = cmd.Process.Kill()
	}
}

func hasNonEmptyEnv(env []string, key string) bool {
	prefix := key + "="
	for _, entry := range env {
		if strings.HasPrefix(entry, prefix) && len(entry) > len(prefix) {
			return true
		}
	}
	return false
}

func appendEnvDefault(env []string, key, value string) []string {
	if hasNonEmptyEnv(env, key) {
		return env
	}
	return append(env, key+"="+value)
}

func (s *Server) ensureShellLocked() (*os.File, error) {
	if s.closed {
		return nil, errors.New("pty server closed")
	}
	if s.ptmx != nil {
		return s.ptmx, nil
	}

	shellPath := pickShell(s.cfg.Shell)
	cmd := exec.Command(shellPath)
	if wd := pickWorkDir(s.cfg.WorkDir); wd != "" {
		cmd.Dir = wd
	}

	env := append([]string(nil), os.Environ()...)
	env = append(env, "TERM=xterm-256color", "COLORTERM=truecolor")
	env = appendEnvDefault(env, "LANG", "C.UTF-8")
	env = appendEnvDefault(env, "PAGER", "less")
	if cmd.Dir != "" {
		env = append(env, "HOME="+cmd.Dir)
	}
	env = append(env, s.cfg.ExtraEnv...)
	cmd.Env = env

	ptmx, err := pty.StartWithSize(cmd, &pty.Winsize{
		Rows: defaultRows,
		Cols: defaultCols,
	})
	if err != nil {
		return nil, fmt.Errorf("start pty (%s): %w", shellPath, err)
	}

	s.ptmx = ptmx
	s.cmd = cmd
	s.scrollback = nil

	go s.readLoop(ptmx, cmd)
	return ptmx, nil
}

func (s *Server) readLoop(ptmx *os.File, cmd *exec.Cmd) {
	buf := make([]byte, 4096)
	var pending []byte

	for {
		n, err := ptmx.Read(buf)
		if n > 0 {
			chunk := buf[:n]
			if len(pending) > 0 {
				combined := make([]byte, len(pending)+n)
				copy(combined, pending)
				copy(combined[len(pending):], chunk)
				chunk = combined
			}
			var text string
			text, pending = SplitValidUTF8(chunk)
			if text != "" {
				s.appendScrollback(text)
				s.sendToActive(ServerFrame{Type: "output", Data: text})
			}
		}
		if err != nil {
			if len(pending) > 0 {
				text := string(pending)
				s.appendScrollback(text)
				s.sendToActive(ServerFrame{Type: "output", Data: text})
			}
			break
		}
	}

	waitErr := cmd.Wait()
	exitCode := 0
	if waitErr != nil {
		var exitErr *exec.ExitError
		if errors.As(waitErr, &exitErr) {
			exitCode = exitErr.ExitCode()
		} else {
			exitCode = -1
		}
	}

	_ = ptmx.Close()

	s.mu.Lock()
	if s.ptmx == ptmx {
		s.ptmx = nil
		s.cmd = nil
	}
	conn := s.activeConn
	s.activeConn = nil
	s.mu.Unlock()

	if conn != nil {
		code := exitCode
		_ = s.writeFrame(conn, ServerFrame{Type: "exit", Code: &code})
		_ = conn.Close()
	}
}

func (s *Server) appendScrollback(text string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.scrollback = append(s.scrollback, text...)
	if len(s.scrollback) > maxScrollbackLen {
		s.scrollback = append([]byte(nil), s.scrollback[len(s.scrollback)-maxScrollbackLen:]...)
	}
}

func (s *Server) sendToActive(frame ServerFrame) {
	s.mu.Lock()
	conn := s.activeConn
	s.mu.Unlock()
	if conn == nil {
		return
	}
	_ = s.writeFrame(conn, frame)
}

func (s *Server) writeFrame(conn net.Conn, frame ServerFrame) error {
	payload, err := json.Marshal(frame)
	if err != nil {
		return err
	}
	payload = append(payload, '\n')
	s.writeMu.Lock()
	defer s.writeMu.Unlock()
	_, err = conn.Write(payload)
	return err
}

func (s *Server) handleConn(conn net.Conn) {
	defer func() {
		s.mu.Lock()
		if s.activeConn == conn {
			s.activeConn = nil
		}
		s.mu.Unlock()
		_ = conn.Close()
	}()

	s.mu.Lock()
	prev := s.activeConn
	s.activeConn = conn
	_, err := s.ensureShellLocked()
	var replay string
	if err == nil && len(s.scrollback) > 0 {
		replay = string(s.scrollback)
	}
	s.mu.Unlock()

	if prev != nil {
		_ = prev.Close()
	}

	if err != nil {
		_ = s.writeFrame(conn, ServerFrame{
			Type:    "error",
			Message: err.Error(),
		})
		return
	}

	if replay != "" {
		if err := s.writeFrame(conn, ServerFrame{
			Type: "output",
			Data: replay,
		}); err != nil {
			return
		}
	}

	scanner := bufio.NewScanner(conn)
	scanner.Buffer(make([]byte, 4096), maxFrameBytes)
	for scanner.Scan() {
		line := scanner.Bytes()
		if len(line) == 0 {
			continue
		}
		var frame ClientFrame
		if err := json.Unmarshal(line, &frame); err != nil {
			_ = s.writeFrame(conn, ServerFrame{
				Type:    "error",
				Message: "invalid frame: " + err.Error(),
			})
			continue
		}

		s.mu.Lock()
		currentPtmx := s.ptmx
		s.mu.Unlock()
		if currentPtmx == nil {
			return
		}

		switch frame.Type {
		case "input":
			if frame.Data == "" {
				continue
			}
			if _, err := io.WriteString(currentPtmx, frame.Data); err != nil {
				return
			}
		case "resize":
			cols, rows := ClampWindowSize(frame.Cols, frame.Rows)
			if err := pty.Setsize(currentPtmx, &pty.Winsize{
				Rows: rows,
				Cols: cols,
			}); err != nil {
				_ = s.writeFrame(conn, ServerFrame{
					Type:    "error",
					Message: "resize failed: " + err.Error(),
				})
			}
		default:
			_ = s.writeFrame(conn, ServerFrame{
				Type:    "error",
				Message: "unknown frame type: " + frame.Type,
			})
		}
	}
}

// Main starts the PTY server on DefaultSocketPath in the foreground.
func Main() {
	srv := NewServer(Config{})
	if err := srv.Serve(context.Background(), DefaultSocketPath); err != nil {
		panic("Error while serving PTY socket : " + err.Error())
	}
}
