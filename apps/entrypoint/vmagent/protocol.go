package vmagent

import (
	"encoding/binary"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"sync"
)

const (
	// DefaultVsockPort is the default AF_VSOCK port for `-mode vm-agent`.
	DefaultVsockPort uint32 = 10789

	// DefaultListenAddr is the default listener address for `-mode vm-agent`.
	DefaultListenAddr = "vsock://:10789"

	// DefaultVerifyShell is the default trusted verifier binary mounted read-only
	// inside Firecracker microVMs (parity with #601).
	DefaultVerifyShell = "/.easyshell-ro/busybox"

	// HeaderSize is the fixed binary frame header length:
	// 1-byte frame type + 4-byte big-endian uint32 payload length.
	HeaderSize = 5

	// MaxFramePayloadBytes caps every incoming and outgoing frame payload at 1 MiB.
	// Enforced before allocating payload buffers to prevent guest OOM / DoS.
	MaxFramePayloadBytes uint32 = 1024 * 1024

	// StreamChunkSize is the maximum raw stdout/stderr chunk emitted per frame.
	StreamChunkSize = 32 * 1024
)

// DefaultVerifyShellArgs are the default arguments passed to DefaultVerifyShell.
var DefaultVerifyShellArgs = []string{"sh", "-s"}

// AgentVersion is reported in `health` RPC responses. It may be overridden via
// `-ldflags "-X entrypoint/vmagent.AgentVersion=..."` during release builds.
var AgentVersion = "0.1.0"

// FrameType identifies the binary frame kind in the 1-byte header prefix.
type FrameType uint8

const (
	FrameReq    FrameType = 0x01 // JSON request envelope (client -> agent)
	FrameResp   FrameType = 0x02 // JSON response envelope (agent -> client)
	FrameStdin  FrameType = 0x03 // Raw stdin bytes (client -> agent)
	FrameStdout FrameType = 0x04 // Raw stdout / PTY output bytes (agent -> client)
	FrameStderr FrameType = 0x05 // Raw stderr bytes (agent -> client)
	FrameResize FrameType = 0x06 // JSON {"cols":N,"rows":N} (client -> agent)
	FrameEOF    FrameType = 0x07 // Empty payload; half-closes stdin (client -> agent)
	FrameExit   FrameType = 0x08 // JSON {"code":N,...} (agent -> client)
)

// String returns a human-readable name for ft.
func (ft FrameType) String() string {
	switch ft {
	case FrameReq:
		return "REQ"
	case FrameResp:
		return "RESP"
	case FrameStdin:
		return "STDIN"
	case FrameStdout:
		return "STDOUT"
	case FrameStderr:
		return "STDERR"
	case FrameResize:
		return "RESIZE"
	case FrameEOF:
		return "EOF"
	case FrameExit:
		return "EXIT"
	default:
		return fmt.Sprintf("UNKNOWN(0x%02x)", uint8(ft))
	}
}

// IsValidFrameType reports whether ft is a defined protocol frame type.
func IsValidFrameType(ft FrameType) bool {
	return ft >= FrameReq && ft <= FrameExit
}

var (
	// ErrFrameTooLarge is returned when a frame's declared or actual payload
	// exceeds the configured maximum frame size (default 1 MiB).
	ErrFrameTooLarge = errors.New("vm-agent frame exceeds maximum payload size")

	// ErrUnknownFrameType is returned when a frame header carries an unrecognized type byte.
	ErrUnknownFrameType = errors.New("vm-agent unknown frame type")

	// ErrInvalidFrame is returned when a frame violates structural invariants
	// (for example, a non-empty EOF frame).
	ErrInvalidFrame = errors.New("vm-agent invalid frame")
)

// Frame is a single decoded binary protocol frame.
type Frame struct {
	Type    FrameType
	Payload []byte
}

// Request is the JSON payload carried by a FrameReq (0x01) frame.
type Request struct {
	Op string `json:"op"`

	// pty options
	Shell string `json:"shell,omitempty"`
	Cols  int    `json:"cols,omitempty"`
	Rows  int    `json:"rows,omitempty"`
	Term  string `json:"term,omitempty"`

	// exec options
	Command string   `json:"command,omitempty"`
	Args    []string `json:"args,omitempty"`

	// shared execution options (pty, exec, verify)
	// Note: Env is intentionally ignored by `verify` to enforce clean VERIFY_EXEC_ENV.
	Cwd            string   `json:"cwd,omitempty"`
	Env            []string `json:"env,omitempty"`
	UID            *uint32  `json:"uid,omitempty"`
	GID            *uint32  `json:"gid,omitempty"`
	TimeoutMs      int      `json:"timeout_ms,omitempty"`
	MaxOutputBytes int      `json:"max_output_bytes,omitempty"`
	CloseStdin     bool     `json:"close_stdin,omitempty"`

	// snapshot options
	Path     string `json:"path,omitempty"`
	MaxBytes int64  `json:"max_bytes,omitempty"`
}

// Response is the JSON payload carried by a FrameResp (0x02) frame.
type Response struct {
	OK        bool   `json:"ok"`
	Error     string `json:"error,omitempty"`
	ErrorCode string `json:"error_code,omitempty"`

	// health / spawn metadata
	AgentVersion string `json:"agent_version,omitempty"`
	PID          int    `json:"pid,omitempty"`
	UptimeMs     int64  `json:"uptime_ms,omitempty"`
	SystemdState string `json:"systemd_state,omitempty"`
	Ready        *bool  `json:"ready,omitempty"`

	// snapshot payload
	Snapshot  string `json:"snapshot,omitempty"`
	FileCount int    `json:"file_count,omitempty"`
	RawBytes  int64  `json:"raw_bytes,omitempty"`
}

// ResizePayload is the JSON payload carried by a FrameResize (0x06) frame.
type ResizePayload struct {
	Cols int `json:"cols"`
	Rows int `json:"rows"`
}

// ExitPayload is the JSON payload carried by a FrameExit (0x08) frame.
type ExitPayload struct {
	Code      int    `json:"code"`
	Signal    string `json:"signal,omitempty"`
	TimedOut  bool   `json:"timed_out,omitempty"`
	Truncated bool   `json:"truncated,omitempty"`
}

// ReadFrame reads a single binary frame using MaxFramePayloadBytes as the cap.
func ReadFrame(r io.Reader) (Frame, error) {
	return ReadFrameWithLimit(r, MaxFramePayloadBytes)
}

// ReadFrameWithLimit reads a single binary frame, rejecting any frame whose
// declared payload length exceeds maxPayload BEFORE allocating a payload buffer.
func ReadFrameWithLimit(r io.Reader, maxPayload uint32) (Frame, error) {
	var hdr [HeaderSize]byte
	if _, err := io.ReadFull(r, hdr[:]); err != nil {
		return Frame{}, err
	}

	ft := FrameType(hdr[0])
	length := binary.BigEndian.Uint32(hdr[1:HeaderSize])

	if length > maxPayload {
		return Frame{}, fmt.Errorf("%w: %d > %d", ErrFrameTooLarge, length, maxPayload)
	}
	if !IsValidFrameType(ft) {
		return Frame{}, fmt.Errorf("%w: 0x%02x", ErrUnknownFrameType, uint8(ft))
	}
	if ft == FrameEOF && length != 0 {
		return Frame{}, fmt.Errorf("%w: EOF frame must have zero length, got %d", ErrInvalidFrame, length)
	}
	if length == 0 {
		return Frame{Type: ft}, nil
	}

	payload := make([]byte, length)
	if _, err := io.ReadFull(r, payload); err != nil {
		return Frame{}, err
	}
	return Frame{Type: ft, Payload: payload}, nil
}

// WriteFrame serializes and writes a single binary frame to w.
func WriteFrame(w io.Writer, ft FrameType, payload []byte) error {
	return WriteFrameWithLimit(w, ft, payload, MaxFramePayloadBytes)
}

// WriteFrameWithLimit serializes and writes a single binary frame enforcing maxPayload.
func WriteFrameWithLimit(w io.Writer, ft FrameType, payload []byte, maxPayload uint32) error {
	if !IsValidFrameType(ft) {
		return fmt.Errorf("%w: 0x%02x", ErrUnknownFrameType, uint8(ft))
	}
	if ft == FrameEOF && len(payload) != 0 {
		return fmt.Errorf("%w: EOF frame must have zero length, got %d", ErrInvalidFrame, len(payload))
	}
	if uint64(len(payload)) > uint64(maxPayload) {
		return fmt.Errorf("%w: %d > %d", ErrFrameTooLarge, len(payload), maxPayload)
	}

	var hdr [HeaderSize]byte
	hdr[0] = byte(ft)
	binary.BigEndian.PutUint32(hdr[1:HeaderSize], uint32(len(payload)))

	if _, err := w.Write(hdr[:]); err != nil {
		return err
	}
	if len(payload) > 0 {
		if _, err := w.Write(payload); err != nil {
			return err
		}
	}
	return nil
}

// WriteJSONFrame marshals v as JSON and writes it as a frame of type ft.
func WriteJSONFrame(w io.Writer, ft FrameType, v any) error {
	data, err := json.Marshal(v)
	if err != nil {
		return err
	}
	return WriteFrame(w, ft, data)
}

// frameWriter serializes concurrent writes to a single connection so frames
// from stdout, stderr, and control goroutines never interleave on the wire.
type frameWriter struct {
	mu sync.Mutex
	w  io.Writer
}

func newFrameWriter(w io.Writer) *frameWriter {
	return &frameWriter{w: w}
}

func (fw *frameWriter) WriteFrame(ft FrameType, payload []byte) error {
	fw.mu.Lock()
	defer fw.mu.Unlock()
	return WriteFrame(fw.w, ft, payload)
}

func (fw *frameWriter) WriteJSON(ft FrameType, v any) error {
	data, err := json.Marshal(v)
	if err != nil {
		return err
	}
	return fw.WriteFrame(ft, data)
}
