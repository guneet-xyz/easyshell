//go:build linux

package vmagent

import (
	"context"
	"io"
	"net"
	"sync"
	"testing"
	"time"

	"golang.org/x/sys/unix"
)

func TestIsAllowedVsockPeer(t *testing.T) {
	var typedNilVM *unix.SockaddrVM

	tests := []struct {
		name     string
		sa       unix.Sockaddr
		wantOK   bool
		wantAddr VsockAddr
	}{
		{
			name:     "host_cid_allowed",
			sa:       &unix.SockaddrVM{CID: unix.VMADDR_CID_HOST, Port: 54321},
			wantOK:   true,
			wantAddr: VsockAddr{CID: unix.VMADDR_CID_HOST, Port: 54321},
		},
		{
			name:   "local_loopback_cid_rejected",
			sa:     &unix.SockaddrVM{CID: unix.VMADDR_CID_LOCAL, Port: 54321},
			wantOK: false,
		},
		{
			name:   "guest_cid_3_rejected",
			sa:     &unix.SockaddrVM{CID: 3, Port: 54321},
			wantOK: false,
		},
		{
			name:   "guest_cid_42_rejected",
			sa:     &unix.SockaddrVM{CID: 42, Port: 10789},
			wantOK: false,
		},
		{
			name:   "cid_any_rejected",
			sa:     &unix.SockaddrVM{CID: unix.VMADDR_CID_ANY, Port: 54321},
			wantOK: false,
		},
		{
			name:   "cid_hypervisor_rejected",
			sa:     &unix.SockaddrVM{CID: unix.VMADDR_CID_HYPERVISOR, Port: 54321},
			wantOK: false,
		},
		{
			name:   "nil_sockaddr_rejected",
			sa:     nil,
			wantOK: false,
		},
		{
			name:   "typed_nil_sockaddr_vm_rejected",
			sa:     typedNilVM,
			wantOK: false,
		},
		{
			name:   "inet4_sockaddr_rejected",
			sa:     &unix.SockaddrInet4{Port: 10789},
			wantOK: false,
		},
		{
			name:   "unix_sockaddr_rejected",
			sa:     &unix.SockaddrUnix{Name: "/tmp/test.sock"},
			wantOK: false,
		},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			if got := isAllowedVsockPeer(tc.sa); got != tc.wantOK {
				t.Fatalf("isAllowedVsockPeer(%T %#v) = %v, want %v", tc.sa, tc.sa, got, tc.wantOK)
			}
			gotAddr, gotOK := parseAllowedVsockPeer(tc.sa)
			if gotOK != tc.wantOK {
				t.Fatalf("parseAllowedVsockPeer(%T %#v) ok = %v, want %v", tc.sa, tc.sa, gotOK, tc.wantOK)
			}
			if tc.wantOK && gotAddr != tc.wantAddr {
				t.Fatalf("parseAllowedVsockPeer(%T %#v) addr = %+v, want %+v", tc.sa, tc.sa, gotAddr, tc.wantAddr)
			}
		})
	}
}

type spoofedAddrConn struct {
	net.Conn
	remote net.Addr
}

func (c *spoofedAddrConn) RemoteAddr() net.Addr {
	return c.remote
}

type chanListener struct {
	conns  chan net.Conn
	closed chan struct{}
	once   sync.Once
}

func newChanListener() *chanListener {
	return &chanListener{
		conns:  make(chan net.Conn, 8),
		closed: make(chan struct{}),
	}
}

func (l *chanListener) Accept() (net.Conn, error) {
	select {
	case c := <-l.conns:
		return c, nil
	case <-l.closed:
		return nil, net.ErrClosed
	}
}

func (l *chanListener) Close() error {
	l.once.Do(func() {
		close(l.closed)
	})
	return nil
}

func (l *chanListener) Addr() net.Addr {
	return VsockAddr{CID: VsockCIDAny, Port: DefaultVsockPort}
}

func TestServerRejectsNonHostVsockPeer(t *testing.T) {
	ln := newChanListener()
	ctx, cancel := context.WithCancel(context.Background())
	srv := NewServer(Config{
		SystemdStateFunc: func(context.Context) (string, bool) { return "", false },
	})
	errCh := make(chan error, 1)
	go func() {
		errCh <- srv.ServeListener(ctx, ln)
	}()
	defer func() {
		cancel()
		if err := <-errCh; err != nil {
			t.Errorf("ServeListener returned error: %v", err)
		}
	}()

	// 1. Non-host vsock CIDs (loopback CID 1, guest CID 3) must be closed
	// immediately without processing frames, while ServeListener stays healthy.
	for _, rejectedCID := range []uint32{unix.VMADDR_CID_LOCAL, 3, unix.VMADDR_CID_ANY} {
		clientConn, serverConn := net.Pipe()
		ln.conns <- &spoofedAddrConn{
			Conn:   serverConn,
			remote: VsockAddr{CID: rejectedCID, Port: 40000},
		}

		_ = clientConn.SetDeadline(time.Now().Add(1 * time.Second))
		buf := make([]byte, 16)
		n, err := clientConn.Read(buf)
		_ = clientConn.Close()
		if n != 0 || err != io.EOF {
			t.Fatalf("CID %d: expected immediate EOF with 0 bytes, got n=%d err=%v", rejectedCID, n, err)
		}
	}

	// 2. Host CID (VMADDR_CID_HOST == 2) must be accepted and served normally.
	client := &Client{
		Dial: func() (net.Conn, error) {
			clientConn, serverConn := net.Pipe()
			ln.conns <- &spoofedAddrConn{
				Conn:   serverConn,
				remote: VsockAddr{CID: VsockCIDHost, Port: 40001},
			}
			return clientConn, nil
		},
	}

	resp, err := client.Health()
	if err != nil {
		t.Fatalf("host CID Health() failed: %v", err)
	}
	if !resp.OK {
		t.Fatalf("expected OK=true from host CID, got %+v", resp)
	}
}
