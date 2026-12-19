package vmagent

import (
	"net"
	"os"
	"path/filepath"
	"testing"
)

func TestParseListenAddr(t *testing.T) {
	tests := []struct {
		name     string
		addr     string
		want     ListenSpec
		wantFail bool
	}{
		{
			name: "vsock_default",
			addr: "vsock://:10789",
			want: ListenSpec{Scheme: "vsock", CID: VsockCIDAny, Port: 10789},
		},
		{
			name: "vsock_wildcard_cid",
			addr: "vsock://*:10789",
			want: ListenSpec{Scheme: "vsock", CID: VsockCIDAny, Port: 10789},
		},
		{
			name: "vsock_any_cid",
			addr: "vsock://ANY:9000",
			want: ListenSpec{Scheme: "vsock", CID: VsockCIDAny, Port: 9000},
		},
		{
			name: "vsock_explicit_cid",
			addr: "vsock://3:10789",
			want: ListenSpec{Scheme: "vsock", CID: 3, Port: 10789},
		},
		{
			name: "unix_absolute",
			addr: "unix:///tmp/opencode/vm-agent.sock",
			want: ListenSpec{Scheme: "unix", UnixPath: "/tmp/opencode/vm-agent.sock"},
		},
		{name: "empty", addr: "", wantFail: true},
		{name: "unsupported_scheme", addr: "tcp://127.0.0.1:10789", wantFail: true},
		{name: "vsock_missing_colon", addr: "vsock://10789", wantFail: true},
		{name: "vsock_missing_port", addr: "vsock://:", wantFail: true},
		{name: "vsock_zero_port", addr: "vsock://:0", wantFail: true},
		{name: "vsock_bad_port", addr: "vsock://:abc", wantFail: true},
		{name: "vsock_bad_cid", addr: "vsock://bad:10789", wantFail: true},
		{name: "unix_empty_path", addr: "unix://", wantFail: true},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			got, err := ParseListenAddr(tc.addr)
			if tc.wantFail {
				if err == nil {
					t.Fatalf("ParseListenAddr(%q) succeeded with %+v, expected error", tc.addr, got)
				}
				return
			}
			if err != nil {
				t.Fatalf("ParseListenAddr(%q) unexpected error: %v", tc.addr, err)
			}
			if got != tc.want {
				t.Fatalf("ParseListenAddr(%q) = %+v, want %+v", tc.addr, got, tc.want)
			}
		})
	}
}

func TestListenUnixRefusesRegularFile(t *testing.T) {
	dir := t.TempDir()
	regularFile := filepath.Join(dir, "not-a-socket")
	if err := os.WriteFile(regularFile, []byte("keep"), 0o644); err != nil {
		t.Fatalf("write regular file: %v", err)
	}

	if _, err := Listen("unix://" + regularFile); err == nil {
		t.Fatal("expected Listen to refuse overwriting a regular file")
	}

	// Ensure the regular file was untouched.
	content, err := os.ReadFile(regularFile)
	if err != nil || string(content) != "keep" {
		t.Fatalf("regular file was modified or removed: content=%q err=%v", content, err)
	}
}

func TestIsAllowedRemoteAddr(t *testing.T) {
	var typedNil *VsockAddr

	tests := []struct {
		name string
		addr net.Addr
		want bool
	}{
		{"vsock_host_value", VsockAddr{CID: VsockCIDHost, Port: 12345}, true},
		{"vsock_host_ptr", &VsockAddr{CID: VsockCIDHost, Port: 12345}, true},
		{"vsock_local_rejected", VsockAddr{CID: 1, Port: 12345}, false},
		{"vsock_guest_rejected", VsockAddr{CID: 3, Port: 12345}, false},
		{"vsock_any_rejected", VsockAddr{CID: VsockCIDAny, Port: 12345}, false},
		{"vsock_nil_ptr_rejected", typedNil, false},
		{"unix_addr_allowed", &net.UnixAddr{Name: "/tmp/test.sock", Net: "unix"}, true},
		{"nil_addr_allowed", nil, true},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			if got := isAllowedRemoteAddr(tc.addr); got != tc.want {
				t.Fatalf("isAllowedRemoteAddr(%T %#v) = %v, want %v", tc.addr, tc.addr, got, tc.want)
			}
		})
	}
}
