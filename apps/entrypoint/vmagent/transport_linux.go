//go:build linux

package vmagent

import (
	"errors"
	"fmt"
	"net"
	"os"
	"sync"
	"syscall"
	"time"

	"golang.org/x/sys/unix"
)

// vsockListener implements net.Listener over Linux AF_VSOCK using pure Go
// syscalls (CGO_ENABLED=0 compatible) integrated with Go's runtime netpoller.
type vsockListener struct {
	file    *os.File
	rawConn syscall.RawConn
	addr    VsockAddr

	closeOnce sync.Once
}

func listenVsock(cid, port uint32) (net.Listener, error) {
	fd, err := unix.Socket(unix.AF_VSOCK, unix.SOCK_STREAM|unix.SOCK_NONBLOCK|unix.SOCK_CLOEXEC, 0)
	if err != nil {
		return nil, fmt.Errorf("socket(AF_VSOCK): %w", err)
	}

	sa := &unix.SockaddrVM{
		CID:  cid,
		Port: port,
	}
	if err := unix.Bind(fd, sa); err != nil {
		_ = unix.Close(fd)
		return nil, fmt.Errorf("bind(AF_VSOCK, cid=%d, port=%d): %w", cid, port, err)
	}

	if err := unix.Listen(fd, unix.SOMAXCONN); err != nil {
		_ = unix.Close(fd)
		return nil, fmt.Errorf("listen(AF_VSOCK, port=%d): %w", port, err)
	}

	localAddr := VsockAddr{CID: cid, Port: port}
	if bound, err := unix.Getsockname(fd); err == nil {
		if svm, ok := bound.(*unix.SockaddrVM); ok {
			localAddr = VsockAddr{CID: svm.CID, Port: svm.Port}
		}
	}

	file := os.NewFile(uintptr(fd), fmt.Sprintf("vsock-listener-%d", port))
	if file == nil {
		_ = unix.Close(fd)
		return nil, errors.New("os.NewFile returned nil for vsock listener fd")
	}

	rawConn, err := file.SyscallConn()
	if err != nil {
		_ = file.Close()
		return nil, fmt.Errorf("vsock listener SyscallConn: %w", err)
	}

	return &vsockListener{
		file:    file,
		rawConn: rawConn,
		addr:    localAddr,
	}, nil
}

// parseAllowedVsockPeer validates that sa is a Linux AF_VSOCK peer address
// originating from the hypervisor host (VMADDR_CID_HOST == 2). Rejecting all
// other CIDs (including VMADDR_CID_LOCAL == 1, guest self CID, and
// VMADDR_CID_ANY) prevents unprivileged guest processes from connecting to the
// root-privileged vm-agent over vsock loopback.
func parseAllowedVsockPeer(sa unix.Sockaddr) (VsockAddr, bool) {
	svm, ok := sa.(*unix.SockaddrVM)
	if !ok || svm == nil || svm.CID != unix.VMADDR_CID_HOST {
		return VsockAddr{}, false
	}
	return VsockAddr{CID: svm.CID, Port: svm.Port}, true
}

// isAllowedVsockPeer reports whether sa is an allowed host AF_VSOCK peer
// (CID == VMADDR_CID_HOST).
func isAllowedVsockPeer(sa unix.Sockaddr) bool {
	_, ok := parseAllowedVsockPeer(sa)
	return ok
}

func (l *vsockListener) Accept() (net.Conn, error) {
	for {
		var (
			nfd       int
			peerSA    unix.Sockaddr
			acceptErr error
		)

		err := l.rawConn.Read(func(fd uintptr) bool {
			for {
				nfd, peerSA, acceptErr = unix.Accept4(int(fd), unix.SOCK_NONBLOCK|unix.SOCK_CLOEXEC)
				if errors.Is(acceptErr, unix.EINTR) ||
					errors.Is(acceptErr, unix.ECONNABORTED) ||
					errors.Is(acceptErr, unix.ECONNRESET) ||
					errors.Is(acceptErr, unix.EPROTO) {
					continue
				}
				if errors.Is(acceptErr, unix.EAGAIN) || errors.Is(acceptErr, unix.EWOULDBLOCK) {
					return false
				}
				return true
			}
		})
		if err != nil {
			if errors.Is(err, os.ErrClosed) {
				return nil, net.ErrClosed
			}
			return nil, err
		}
		if acceptErr != nil {
			if errors.Is(acceptErr, unix.EINVAL) || errors.Is(acceptErr, unix.EBADF) {
				return nil, net.ErrClosed
			}
			return nil, acceptErr
		}

		// Security invariant (#617): accept only connections from the hypervisor
		// host (VMADDR_CID_HOST == 2). Immediately close and ignore any non-host
		// peer (e.g. VMADDR_CID_LOCAL loopback from inside the guest) and keep
		// accepting so ServeListener never crashes or stalls.
		remote, ok := parseAllowedVsockPeer(peerSA)
		if !ok {
			_ = unix.Close(nfd)
			continue
		}

		cf := os.NewFile(uintptr(nfd), fmt.Sprintf("vsock-conn-%d-%d", remote.CID, remote.Port))
		if cf == nil {
			_ = unix.Close(nfd)
			return nil, errors.New("os.NewFile returned nil for accepted vsock fd")
		}

		return &vsockConn{
			file:       cf,
			localAddr:  l.addr,
			remoteAddr: remote,
		}, nil
	}
}

func (l *vsockListener) Close() error {
	var err error
	l.closeOnce.Do(func() {
		err = l.file.Close()
	})
	return err
}

func (l *vsockListener) Addr() net.Addr {
	return l.addr
}

// vsockConn wraps an accepted non-blocking AF_VSOCK file descriptor as a net.Conn.
type vsockConn struct {
	file       *os.File
	localAddr  VsockAddr
	remoteAddr VsockAddr
}

func (c *vsockConn) Read(p []byte) (int, error) {
	return c.file.Read(p)
}

func (c *vsockConn) Write(p []byte) (int, error) {
	return c.file.Write(p)
}

func (c *vsockConn) Close() error {
	return c.file.Close()
}

func (c *vsockConn) LocalAddr() net.Addr {
	return c.localAddr
}

func (c *vsockConn) RemoteAddr() net.Addr {
	return c.remoteAddr
}

func (c *vsockConn) SetDeadline(t time.Time) error {
	return c.file.SetDeadline(t)
}

func (c *vsockConn) SetReadDeadline(t time.Time) error {
	return c.file.SetReadDeadline(t)
}

func (c *vsockConn) SetWriteDeadline(t time.Time) error {
	return c.file.SetWriteDeadline(t)
}
