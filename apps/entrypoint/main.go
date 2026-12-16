package main

import (
	"context"
	"entrypoint/boot"
	"entrypoint/daemon"
	"entrypoint/ptyserver"
	"entrypoint/session"
	"entrypoint/submission"
	"entrypoint/vmagent"
	"errors"
	"flag"
	"fmt"
	"os"
	"os/signal"
	"strings"
	"syscall"
)

func parseVerifyShellArgs(raw string) []string {
	if strings.TrimSpace(raw) == "" {
		return []string{}
	}
	parts := strings.Split(raw, ",")
	args := make([]string, 0, len(parts))
	for _, p := range parts {
		trimmed := strings.TrimSpace(p)
		if trimmed != "" {
			args = append(args, trimmed)
		}
	}
	return args
}

func main() {
	modePtr := flag.String("mode", "unset", "(required) mode in which you which to execute the image")
	vmAgentListenPtr := flag.String("vm-agent-listen", vmagent.DefaultListenAddr, "listen address for -mode vm-agent (vsock://:10789 or unix:///path/to/sock)")
	verifyShellPtr := flag.String("verify-shell", vmagent.DefaultVerifyShell, "trusted verifier shell binary for -mode vm-agent")
	verifyShellArgsPtr := flag.String("verify-shell-args", strings.Join(vmagent.DefaultVerifyShellArgs, ","), "comma-separated arguments passed to -verify-shell for -mode vm-agent")

	flag.Parse()

	switch *modePtr {

	case "unset":
		panic("-mode: option is required")
	case "session":
		boot.Run()
		fmt.Println("running in session mode")
		session.Main()
	case "pty":
		boot.Run()
		fmt.Println("running in pty mode")
		go daemon.Run()
		ptyserver.Main()
	case "submission":
		boot.Run()
		fmt.Println("running in submission mode")
		submission.Main()
	case "hold":
		boot.Run()
		fmt.Println("running in hold mode")
		submission.Hold()
	case "snapshot":
		if err := submission.Snapshot("/home", os.Stdout); err != nil {
			if errors.Is(err, submission.ErrSnapshotTooLarge) {
				fmt.Fprintf(os.Stderr, "snapshot too large: %v\n", err)
				os.Exit(submission.SnapshotTooLargeExitCode)
			}
			fmt.Fprintf(os.Stderr, "snapshot failed: %v\n", err)
			os.Exit(1)
		}
	case "vm-agent":
		ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGTERM, syscall.SIGINT)
		defer stop()
		srv := vmagent.NewServer(vmagent.Config{
			VerifyShell:     *verifyShellPtr,
			VerifyShellArgs: parseVerifyShellArgs(*verifyShellArgsPtr),
		})
		if err := srv.Serve(ctx, *vmAgentListenPtr); err != nil {
			fmt.Fprintf(os.Stderr, "vm-agent failed: %v\n", err)
			os.Exit(1)
		}
	default:
		panic("-mode: provide a valid value ('session', 'pty', 'submission', 'hold', 'snapshot', or 'vm-agent')")
	}

	os.Exit(0)
}
