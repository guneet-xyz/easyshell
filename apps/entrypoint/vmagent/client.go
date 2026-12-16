package vmagent

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
)

// ExecResult aggregates streamed stdout/stderr frames and the final EXIT frame
// from an `exec` or `verify` RPC.
type ExecResult struct {
	PID       int
	ExitCode  int
	Signal    string
	TimedOut  bool
	Truncated bool
	Stdout    []byte
	Stderr    []byte
}

// Client is a lightweight reference client for the vm-agent binary framed protocol.
// Each RPC dials a fresh connection via Dial (one connection per RPC stream).
type Client struct {
	Dial func() (net.Conn, error)
}

// NewUnixClient constructs a Client dialing a Unix domain socket at sockPath.
func NewUnixClient(sockPath string) *Client {
	return &Client{
		Dial: func() (net.Conn, error) {
			return net.Dial("unix", sockPath)
		},
	}
}

// Health executes the `health` unary RPC.
func (c *Client) Health() (Response, error) {
	conn, err := c.Dial()
	if err != nil {
		return Response{}, err
	}
	defer func() { _ = conn.Close() }()

	if err := WriteJSONFrame(conn, FrameReq, Request{Op: "health"}); err != nil {
		return Response{}, err
	}
	return readResponseFrame(conn)
}

// Snapshot executes the `snapshot` unary RPC.
func (c *Client) Snapshot(path string, maxBytes int64) (Response, error) {
	conn, err := c.Dial()
	if err != nil {
		return Response{}, err
	}
	defer func() { _ = conn.Close() }()

	req := Request{
		Op:       "snapshot",
		Path:     path,
		MaxBytes: maxBytes,
	}
	if err := WriteJSONFrame(conn, FrameReq, req); err != nil {
		return Response{}, err
	}
	return readResponseFrame(conn)
}

// Exec runs an `exec` RPC, streaming optional stdin bytes in chunks followed by
// an EOF frame, and collecting all STDOUT/STDERR frames until EXIT.
func (c *Client) Exec(req Request, stdin []byte) (ExecResult, error) {
	req.Op = "exec"
	return c.runStreamingCommand(req, stdin)
}

// Verify runs a `verify` RPC, streaming verifyScript over STDIN frames followed
// by EOF, and collecting all STDOUT/STDERR frames until EXIT.
func (c *Client) Verify(req Request, verifyScript []byte) (ExecResult, error) {
	req.Op = "verify"
	req.CloseStdin = false
	return c.runStreamingCommand(req, verifyScript)
}

func (c *Client) runStreamingCommand(req Request, stdin []byte) (ExecResult, error) {
	conn, err := c.Dial()
	if err != nil {
		return ExecResult{}, err
	}

	if err := WriteJSONFrame(conn, FrameReq, req); err != nil {
		_ = conn.Close()
		return ExecResult{}, err
	}

	resp, err := readResponseFrame(conn)
	if err != nil {
		_ = conn.Close()
		return ExecResult{}, err
	}
	if !resp.OK {
		_ = conn.Close()
		return ExecResult{}, fmt.Errorf("vm-agent %s failed (%s): %s", req.Op, resp.ErrorCode, resp.Error)
	}

	stdinDone := make(chan struct{})
	if req.CloseStdin {
		close(stdinDone)
	} else {
		go func() {
			defer close(stdinDone)
			data := stdin
			for len(data) > 0 {
				chunkSize := len(data)
				if chunkSize > StreamChunkSize {
					chunkSize = StreamChunkSize
				}
				if err := WriteFrame(conn, FrameStdin, data[:chunkSize]); err != nil {
					return
				}
				data = data[chunkSize:]
			}
			_ = WriteFrame(conn, FrameEOF, nil)
		}()
	}

	defer func() {
		_ = conn.Close()
		<-stdinDone
	}()

	var (
		stdout bytes.Buffer
		stderr bytes.Buffer
	)
	for {
		frame, err := ReadFrame(conn)
		if err != nil {
			return ExecResult{}, err
		}
		switch frame.Type {
		case FrameStdout:
			stdout.Write(frame.Payload)
		case FrameStderr:
			stderr.Write(frame.Payload)
		case FrameExit:
			var exit ExitPayload
			if err := json.Unmarshal(frame.Payload, &exit); err != nil {
				return ExecResult{}, fmt.Errorf("decode EXIT frame: %w", err)
			}
			return ExecResult{
				PID:       resp.PID,
				ExitCode:  exit.Code,
				Signal:    exit.Signal,
				TimedOut:  exit.TimedOut,
				Truncated: exit.Truncated,
				Stdout:    stdout.Bytes(),
				Stderr:    stderr.Bytes(),
			}, nil
		default:
			return ExecResult{}, fmt.Errorf("unexpected frame %s during %s", frame.Type, req.Op)
		}
	}
}

// PTYSession represents an active interactive `pty` RPC stream.
type PTYSession struct {
	Conn net.Conn
	PID  int
	fw   *frameWriter
}

// OpenPTY dials a `pty` RPC stream and returns an active PTYSession after the
// agent confirms spawn with RESP {"ok": true, "pid": ...}.
func (c *Client) OpenPTY(req Request) (*PTYSession, error) {
	conn, err := c.Dial()
	if err != nil {
		return nil, err
	}
	req.Op = "pty"
	if err := WriteJSONFrame(conn, FrameReq, req); err != nil {
		_ = conn.Close()
		return nil, err
	}
	resp, err := readResponseFrame(conn)
	if err != nil {
		_ = conn.Close()
		return nil, err
	}
	if !resp.OK {
		_ = conn.Close()
		return nil, fmt.Errorf("vm-agent pty failed (%s): %s", resp.ErrorCode, resp.Error)
	}
	return &PTYSession{
		Conn: conn,
		PID:  resp.PID,
		fw:   newFrameWriter(conn),
	}, nil
}

// WriteInput sends raw bytes as a STDIN frame.
func (p *PTYSession) WriteInput(data []byte) error {
	return p.fw.WriteFrame(FrameStdin, data)
}

// Resize sends a live RESIZE frame.
func (p *PTYSession) Resize(cols, rows int) error {
	return p.fw.WriteJSON(FrameResize, ResizePayload{Cols: cols, Rows: rows})
}

// ReadFrame reads the next frame (STDOUT or EXIT) from the PTY stream.
func (p *PTYSession) ReadFrame() (Frame, error) {
	return ReadFrame(p.Conn)
}

// Close closes the underlying connection, causing the agent to terminate and
// reap the PTY child process group.
func (p *PTYSession) Close() error {
	return p.Conn.Close()
}

func readResponseFrame(r io.Reader) (Response, error) {
	frame, err := ReadFrame(r)
	if err != nil {
		return Response{}, err
	}
	if frame.Type != FrameResp {
		return Response{}, fmt.Errorf("expected RESP frame, got %s", frame.Type)
	}
	var resp Response
	if err := json.Unmarshal(frame.Payload, &resp); err != nil {
		return Response{}, errors.New("decode RESP frame: " + err.Error())
	}
	return resp, nil
}
