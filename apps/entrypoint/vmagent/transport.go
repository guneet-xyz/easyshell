package vmagent

import (
	"errors"
	"fmt"
	"net"
	"os"
	"path/filepath"
	"strconv"
	"strings"
)

// VsockCIDAny mirrors Linux VMADDR_CID_ANY (0xFFFFFFFF) in a portable constant.
const VsockCIDAny uint32 = 0xFFFFFFFF

// VsockCIDHost mirrors Linux VMADDR_CID_HOST (2) in a portable constant.
const VsockCIDHost uint32 = 2

// ErrVsockUnsupported is returned on non-Linux platforms when attempting to
// bind an AF_VSOCK listener.
var ErrVsockUnsupported = errors.New("AF_VSOCK is only supported on Linux")

// VsockAddr implements net.Addr for AF_VSOCK endpoints.
type VsockAddr struct {
	CID  uint32
	Port uint32
}

// Network returns "vsock".
func (a VsockAddr) Network() string {
	return "vsock"
}

// String formats the address as "vsock(<cid>:<port>)".
func (a VsockAddr) String() string {
	if a.CID == VsockCIDAny {
		return fmt.Sprintf("vsock(*:%d)", a.Port)
	}
	return fmt.Sprintf("vsock(%d:%d)", a.CID, a.Port)
}

// ListenSpec represents a parsed `-vm-agent-listen` address.
type ListenSpec struct {
	Scheme   string // "vsock" or "unix"
	CID      uint32 // vsock only (VsockCIDAny when unspecified)
	Port     uint32 // vsock only
	UnixPath string // unix only
}

// ParseListenAddr parses a listen address in one of the supported formats:
//   - vsock://:10789
//   - vsock://<cid>:<port> (cid may be empty, "*", or "any" for VMADDR_CID_ANY)
//   - unix:///path/to/socket.sock
func ParseListenAddr(addr string) (ListenSpec, error) {
	if strings.HasPrefix(addr, "vsock://") {
		rest := strings.TrimPrefix(addr, "vsock://")
		idx := strings.LastIndex(rest, ":")
		if idx < 0 {
			return ListenSpec{}, fmt.Errorf("invalid vsock listen address %q: expected vsock://[cid]:<port>", addr)
		}
		cidStr := rest[:idx]
		portStr := rest[idx+1:]
		if portStr == "" {
			return ListenSpec{}, fmt.Errorf("invalid vsock listen address %q: missing port", addr)
		}
		port64, err := strconv.ParseUint(portStr, 10, 32)
		if err != nil || port64 == 0 {
			return ListenSpec{}, fmt.Errorf("invalid vsock port %q in %q", portStr, addr)
		}

		cid := VsockCIDAny
		if cidStr != "" && cidStr != "*" && !strings.EqualFold(cidStr, "any") {
			cid64, err := strconv.ParseUint(cidStr, 10, 32)
			if err != nil {
				return ListenSpec{}, fmt.Errorf("invalid vsock CID %q in %q", cidStr, addr)
			}
			cid = uint32(cid64)
		}

		return ListenSpec{
			Scheme: "vsock",
			CID:    cid,
			Port:   uint32(port64),
		}, nil
	}

	if strings.HasPrefix(addr, "unix://") {
		sockPath := strings.TrimPrefix(addr, "unix://")
		if sockPath == "" {
			return ListenSpec{}, fmt.Errorf("invalid unix listen address %q: empty socket path", addr)
		}
		return ListenSpec{
			Scheme:   "unix",
			UnixPath: sockPath,
		}, nil
	}

	return ListenSpec{}, fmt.Errorf("unsupported listen address %q: expected vsock:// or unix://", addr)
}

// Listen parses addr and creates the corresponding net.Listener.
func Listen(addr string) (net.Listener, error) {
	spec, err := ParseListenAddr(addr)
	if err != nil {
		return nil, err
	}
	switch spec.Scheme {
	case "unix":
		return listenUnix(spec.UnixPath)
	case "vsock":
		return listenVsock(spec.CID, spec.Port)
	default:
		return nil, fmt.Errorf("unsupported scheme %q", spec.Scheme)
	}
}

func listenUnix(sockPath string) (net.Listener, error) {
	if dir := filepath.Dir(sockPath); dir != "" && dir != "." {
		if err := os.MkdirAll(dir, 0o755); err != nil {
			return nil, fmt.Errorf("mkdir %s: %w", dir, err)
		}
	}
	if info, err := os.Lstat(sockPath); err == nil {
		if info.Mode()&os.ModeSocket == 0 {
			return nil, fmt.Errorf("refusing to overwrite non-socket file %q", sockPath)
		}
		if err := os.Remove(sockPath); err != nil {
			return nil, fmt.Errorf("remove stale socket %s: %w", sockPath, err)
		}
	} else if !os.IsNotExist(err) {
		return nil, fmt.Errorf("stat socket %s: %w", sockPath, err)
	}

	ln, err := net.Listen("unix", sockPath)
	if err != nil {
		return nil, fmt.Errorf("listen unix %s: %w", sockPath, err)
	}
	return ln, nil
}
