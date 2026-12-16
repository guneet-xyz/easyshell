//go:build !linux

package vmagent

import "net"

func listenVsock(_, _ uint32) (net.Listener, error) {
	return nil, ErrVsockUnsupported
}
