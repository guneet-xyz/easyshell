package main

import (
	"entrypoint/boot"
	"entrypoint/daemon"
	"entrypoint/ptyserver"
	"entrypoint/session"
	"entrypoint/submission"
	"errors"
	"flag"
	"fmt"
	"os"
)

func main() {
	modePtr := flag.String("mode", "unset", "(required) mode in which you which to execute the image")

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
	default:
		panic("-mode: provide a valid value ('session', 'pty', 'submission', 'hold', or 'snapshot')")
	}

	os.Exit(0)
}
