package vmagent

import (
	"bytes"
	"encoding/binary"
	"errors"
	"io"
	"testing"
)

func TestFrameRoundTripAllTypes(t *testing.T) {
	tests := []struct {
		name    string
		ft      FrameType
		payload []byte
	}{
		{"req", FrameReq, []byte(`{"op":"health"}`)},
		{"resp", FrameResp, []byte(`{"ok":true}`)},
		{"stdin", FrameStdin, []byte("hello\x00world\n")},
		{"stdout", FrameStdout, []byte("out bytes")},
		{"stderr", FrameStderr, []byte("err bytes")},
		{"resize", FrameResize, []byte(`{"cols":120,"rows":40}`)},
		{"eof", FrameEOF, nil},
		{"exit", FrameExit, []byte(`{"code":0}`)},
	}

	var buf bytes.Buffer
	for _, tc := range tests {
		if err := WriteFrame(&buf, tc.ft, tc.payload); err != nil {
			t.Fatalf("WriteFrame(%s) failed: %v", tc.name, err)
		}
	}

	for _, tc := range tests {
		got, err := ReadFrame(&buf)
		if err != nil {
			t.Fatalf("ReadFrame(%s) failed: %v", tc.name, err)
		}
		if got.Type != tc.ft {
			t.Fatalf("%s: type = %s, want %s", tc.name, got.Type, tc.ft)
		}
		if !bytes.Equal(got.Payload, tc.payload) {
			t.Fatalf("%s: payload = %q, want %q", tc.name, got.Payload, tc.payload)
		}
	}

	if _, err := ReadFrame(&buf); !errors.Is(err, io.EOF) {
		t.Fatalf("expected io.EOF at end of stream, got %v", err)
	}
}

func TestReadFrameRejectsOversizedBeforeAllocation(t *testing.T) {
	// Declare a 4 GiB payload with zero trailing bytes.
	// If ReadFrame allocated before checking length, this would OOM/panic.
	var hdr [HeaderSize]byte
	hdr[0] = byte(FrameStdin)
	binary.BigEndian.PutUint32(hdr[1:HeaderSize], 0xFFFFFFFF)

	_, err := ReadFrame(bytes.NewReader(hdr[:]))
	if !errors.Is(err, ErrFrameTooLarge) {
		t.Fatalf("expected ErrFrameTooLarge, got %v", err)
	}

	// Exact boundary: MaxFramePayloadBytes + 1 must be rejected.
	binary.BigEndian.PutUint32(hdr[1:HeaderSize], MaxFramePayloadBytes+1)
	_, err = ReadFrame(bytes.NewReader(hdr[:]))
	if !errors.Is(err, ErrFrameTooLarge) {
		t.Fatalf("expected ErrFrameTooLarge at cap+1, got %v", err)
	}

	// Exact boundary: MaxFramePayloadBytes succeeds.
	exactPayload := bytes.Repeat([]byte("a"), int(MaxFramePayloadBytes))
	var exactBuf bytes.Buffer
	if err := WriteFrame(&exactBuf, FrameStdout, exactPayload); err != nil {
		t.Fatalf("WriteFrame at exact 1 MiB cap failed: %v", err)
	}
	got, err := ReadFrame(&exactBuf)
	if err != nil {
		t.Fatalf("ReadFrame at exact 1 MiB cap failed: %v", err)
	}
	if len(got.Payload) != int(MaxFramePayloadBytes) {
		t.Fatalf("payload len = %d, want %d", len(got.Payload), MaxFramePayloadBytes)
	}
}

func TestReadFrameRejectsMalformedFrames(t *testing.T) {
	t.Run("unknown_type", func(t *testing.T) {
		var hdr [HeaderSize]byte
		hdr[0] = 0x7F
		binary.BigEndian.PutUint32(hdr[1:HeaderSize], 0)
		_, err := ReadFrame(bytes.NewReader(hdr[:]))
		if !errors.Is(err, ErrUnknownFrameType) {
			t.Fatalf("expected ErrUnknownFrameType, got %v", err)
		}
	})

	t.Run("non_empty_eof", func(t *testing.T) {
		var raw bytes.Buffer
		raw.WriteByte(byte(FrameEOF))
		_ = binary.Write(&raw, binary.BigEndian, uint32(3))
		raw.WriteString("bad")
		_, err := ReadFrame(&raw)
		if !errors.Is(err, ErrInvalidFrame) {
			t.Fatalf("expected ErrInvalidFrame for non-empty EOF, got %v", err)
		}
	})

	t.Run("truncated_header", func(t *testing.T) {
		_, err := ReadFrame(bytes.NewReader([]byte{0x01, 0x00}))
		if !errors.Is(err, io.ErrUnexpectedEOF) {
			t.Fatalf("expected io.ErrUnexpectedEOF, got %v", err)
		}
	})

	t.Run("truncated_payload", func(t *testing.T) {
		var raw bytes.Buffer
		raw.WriteByte(byte(FrameStdin))
		_ = binary.Write(&raw, binary.BigEndian, uint32(10))
		raw.WriteString("short")
		_, err := ReadFrame(&raw)
		if !errors.Is(err, io.ErrUnexpectedEOF) {
			t.Fatalf("expected io.ErrUnexpectedEOF, got %v", err)
		}
	})
}

func TestWriteFrameValidation(t *testing.T) {
	var buf bytes.Buffer
	if err := WriteFrame(&buf, FrameType(0x99), nil); !errors.Is(err, ErrUnknownFrameType) {
		t.Fatalf("expected ErrUnknownFrameType, got %v", err)
	}
	if err := WriteFrame(&buf, FrameEOF, []byte("x")); !errors.Is(err, ErrInvalidFrame) {
		t.Fatalf("expected ErrInvalidFrame, got %v", err)
	}
	oversized := make([]byte, MaxFramePayloadBytes+1)
	if err := WriteFrame(&buf, FrameStdout, oversized); !errors.Is(err, ErrFrameTooLarge) {
		t.Fatalf("expected ErrFrameTooLarge, got %v", err)
	}
}
