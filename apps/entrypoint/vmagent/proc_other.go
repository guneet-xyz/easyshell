//go:build !linux

package vmagent

import (
	"errors"
	"os"
	"os/exec"
	"syscall"
)

var errPTYUnsupported = errors.New("vm-agent PTY is only supported on Linux")

func configureExecProcAttr(_ *exec.Cmd, _, _ *uint32) {}

func startPTY(_ *exec.Cmd, _, _ uint16, _, _ *uint32) (*os.File, error) {
	return nil, errPTYUnsupported
}

func resizePTY(_ *os.File, _, _ uint16) error {
	return errPTYUnsupported
}

func killProcessGroup(_ int, _ syscall.Signal) {}

func killProcessTree(_ int, _ syscall.Signal) {}

func killPTYSession(_ *os.File, _ int, _ syscall.Signal) {}

func killPTYSessionTree(_ *os.File, _ int, _ syscall.Signal) {}

func extractExitStatus(waitErr error) (int, string) {
	if waitErr == nil {
		return 0, ""
	}
	var exitErr *exec.ExitError
	if errors.As(waitErr, &exitErr) {
		return exitErr.ExitCode(), ""
	}
	return -1, ""
}
