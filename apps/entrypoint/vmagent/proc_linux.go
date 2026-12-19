//go:build linux

package vmagent

import (
	"errors"
	"fmt"
	"os"
	"os/exec"
	"strconv"
	"strings"
	"syscall"

	"github.com/creack/pty"
	"golang.org/x/sys/unix"
)

func buildCredential(uid, gid *uint32) *syscall.Credential {
	if uid == nil && gid == nil {
		return nil
	}
	targetUID := uint32(os.Geteuid())
	targetGID := uint32(os.Getegid())
	if uid != nil {
		targetUID = *uid
	}
	if gid != nil {
		targetGID = *gid
	}
	// Avoid EPERM on setgroups(0, nil) when running unprivileged (e.g. CI tests)
	// and the caller explicitly passed the current effective uid/gid.
	if os.Geteuid() != 0 && targetUID == uint32(os.Geteuid()) && targetGID == uint32(os.Getegid()) {
		return nil
	}
	return &syscall.Credential{
		Uid: targetUID,
		Gid: targetGID,
	}
}

func configureExecProcAttr(cmd *exec.Cmd, uid, gid *uint32) {
	cmd.SysProcAttr = &syscall.SysProcAttr{
		Setpgid:    true,
		Credential: buildCredential(uid, gid),
	}
}

func startPTY(cmd *exec.Cmd, cols, rows uint16, uid, gid *uint32) (*os.File, error) {
	rawPtmx, tty, err := pty.Open()
	if err != nil {
		return nil, fmt.Errorf("open pty: %w", err)
	}

	if err := pty.Setsize(rawPtmx, &pty.Winsize{Rows: rows, Cols: cols}); err != nil {
		_ = tty.Close()
		_ = rawPtmx.Close()
		return nil, fmt.Errorf("set initial pty size: %w", err)
	}

	cred := buildCredential(uid, gid)
	if cred != nil && os.Geteuid() == 0 {
		if err := tty.Chown(int(cred.Uid), int(cred.Gid)); err != nil {
			_ = tty.Close()
			_ = rawPtmx.Close()
			return nil, fmt.Errorf("chown pty slave: %w", err)
		}
	}

	// Re-wrap ptmx as a non-blocking fd registered with Go's runtime netpoller
	// so ptmx.Close() immediately unblocks any concurrent ptmx.Read().
	ptmx, err := makeNonBlockingFile(rawPtmx, "/dev/ptmx")
	if err != nil {
		_ = tty.Close()
		_ = rawPtmx.Close()
		return nil, fmt.Errorf("configure non-blocking ptmx: %w", err)
	}

	cmd.Stdin = tty
	cmd.Stdout = tty
	cmd.Stderr = tty
	cmd.SysProcAttr = &syscall.SysProcAttr{
		Setsid:     true,
		Setctty:    true,
		Ctty:       0,
		Credential: cred,
	}

	if err := cmd.Start(); err != nil {
		_ = tty.Close()
		_ = ptmx.Close()
		return nil, fmt.Errorf("start pty command: %w", err)
	}

	_ = tty.Close()
	return ptmx, nil
}

func makeNonBlockingFile(orig *os.File, name string) (*os.File, error) {
	nfd, err := unix.FcntlInt(orig.Fd(), unix.F_DUPFD_CLOEXEC, 0)
	if err != nil {
		return nil, err
	}
	if err := unix.SetNonblock(nfd, true); err != nil {
		_ = unix.Close(nfd)
		return nil, err
	}
	f := os.NewFile(uintptr(nfd), name)
	if f == nil {
		_ = unix.Close(nfd)
		return nil, errors.New("os.NewFile returned nil")
	}
	_ = orig.Close()
	return f, nil
}

func resizePTY(ptmx *os.File, cols, rows uint16) error {
	rawConn, err := ptmx.SyscallConn()
	if err != nil {
		return err
	}
	var ioctlErr error
	if err := rawConn.Control(func(fd uintptr) {
		ioctlErr = unix.IoctlSetWinsize(int(fd), unix.TIOCSWINSZ, &unix.Winsize{
			Row: rows,
			Col: cols,
		})
	}); err != nil {
		return err
	}
	return ioctlErr
}

func killProcessGroup(pgid int, sig syscall.Signal) {
	if pgid <= 0 {
		return
	}
	_ = unix.Kill(-pgid, sig)
}

// killProcessTree signals rootPID, its process group, and any still-attached
// descendants discovered via /proc (including setsid children whose ppid still
// links to rootPID). Must only be called while rootPID has not yet been reaped.
func killProcessTree(rootPID int, sig syscall.Signal) {
	if rootPID <= 0 {
		return
	}
	descendants := findDescendantEntries(rootPID)
	_ = unix.Kill(-rootPID, sig)
	_ = unix.Kill(rootPID, sig)
	signalDescendants(descendants, rootPID, sig)
}

// killPTYSession terminates the PTY's leader process group AND any job-control
// child process groups belonging to the same session (sid).
func killPTYSession(ptmx *os.File, sid int, sig syscall.Signal) {
	if sid <= 0 {
		return
	}
	// 1. Signal the foreground process group if the PTY is still open.
	if ptmx != nil {
		if rawConn, err := ptmx.SyscallConn(); err == nil {
			var fgPgid int
			_ = rawConn.Control(func(fd uintptr) {
				if p, ioctlErr := unix.IoctlGetInt(int(fd), unix.TIOCGPGRP); ioctlErr == nil {
					fgPgid = p
				}
			})
			if fgPgid > 0 && fgPgid != sid {
				_ = unix.Kill(-fgPgid, sig)
			}
		}
	}

	// 2. Signal the session leader's own process group.
	_ = unix.Kill(-sid, sig)

	// 3. Signal any remaining processes in the same Linux session (e.g. background
	// job-control children spawned by an interactive shell in their own pgrp).
	for _, pid := range findSessionPIDs(sid) {
		_ = unix.Kill(pid, sig)
	}
}

// killPTYSessionTree terminates the PTY session AND any still-attached
// descendants discovered via /proc (such as setsid children before the leader
// exits). Must only be called while sid (the leader PID) has not been reaped.
func killPTYSessionTree(ptmx *os.File, sid int, sig syscall.Signal) {
	if sid <= 0 {
		return
	}
	descendants := findDescendantEntries(sid)
	killPTYSession(ptmx, sid, sig)
	_ = unix.Kill(sid, sig)
	signalDescendants(descendants, sid, sig)
}

func signalDescendants(descendants []procEntry, rootPID int, sig syscall.Signal) {
	if len(descendants) == 0 {
		return
	}
	selfPID := os.Getpid()
	selfPgrp := unix.Getpgrp()
	for _, d := range descendants {
		if d.pid <= 1 || d.pid == selfPID || d.pid == rootPID {
			continue
		}
		if d.pgrp > 1 && d.pgrp != selfPgrp && d.pgrp != rootPID {
			_ = unix.Kill(-d.pgrp, sig)
		}
		_ = unix.Kill(d.pid, sig)
	}
}

type procEntry struct {
	pid  int
	ppid int
	pgrp int
	sid  int
}

func readProcTable() []procEntry {
	entries, err := os.ReadDir("/proc")
	if err != nil {
		return nil
	}
	procs := make([]procEntry, 0, len(entries))
	for _, entry := range entries {
		if !entry.IsDir() {
			continue
		}
		pid, err := strconv.Atoi(entry.Name())
		if err != nil || pid <= 1 {
			continue
		}
		data, err := os.ReadFile("/proc/" + entry.Name() + "/stat")
		if err != nil {
			continue
		}
		// Format: "<pid> (<comm>) <state> <ppid> <pgrp> <session> ..."
		// comm may contain spaces or parentheses, so anchor on the LAST ')'.
		closeParen := strings.LastIndexByte(string(data), ')')
		if closeParen < 0 || closeParen+2 >= len(data) {
			continue
		}
		fields := strings.Fields(string(data[closeParen+2:]))
		// fields[0]=state, fields[1]=ppid, fields[2]=pgrp, fields[3]=session
		if len(fields) < 4 {
			continue
		}
		ppid, err1 := strconv.Atoi(fields[1])
		pgrp, err2 := strconv.Atoi(fields[2])
		sid, err3 := strconv.Atoi(fields[3])
		if err1 != nil || err2 != nil || err3 != nil {
			continue
		}
		procs = append(procs, procEntry{
			pid:  pid,
			ppid: ppid,
			pgrp: pgrp,
			sid:  sid,
		})
	}
	return procs
}

func findSessionPIDs(targetSID int) []int {
	if targetSID <= 0 {
		return nil
	}
	selfPID := os.Getpid()
	var pids []int
	for _, p := range readProcTable() {
		if p.pid != selfPID && p.sid == targetSID {
			pids = append(pids, p.pid)
		}
	}
	return pids
}

func findDescendantEntries(rootPID int) []procEntry {
	if rootPID <= 0 {
		return nil
	}
	procs := readProcTable()
	children := make(map[int][]procEntry, len(procs))
	for _, p := range procs {
		children[p.ppid] = append(children[p.ppid], p)
	}

	selfPID := os.Getpid()
	seen := map[int]struct{}{rootPID: {}, selfPID: {}}
	queue := []int{rootPID}
	var descendants []procEntry
	for len(queue) > 0 {
		cur := queue[0]
		queue = queue[1:]
		for _, child := range children[cur] {
			if _, ok := seen[child.pid]; ok {
				continue
			}
			seen[child.pid] = struct{}{}
			descendants = append(descendants, child)
			queue = append(queue, child.pid)
		}
	}
	return descendants
}

func extractExitStatus(waitErr error) (int, string) {
	if waitErr == nil {
		return 0, ""
	}
	var exitErr *exec.ExitError
	if errors.As(waitErr, &exitErr) {
		if ws, ok := exitErr.Sys().(syscall.WaitStatus); ok && ws.Signaled() {
			sig := ws.Signal()
			return 128 + int(sig), unix.SignalName(sig)
		}
		return exitErr.ExitCode(), ""
	}
	return -1, ""
}
