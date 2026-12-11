package main

import (
	"entrypoint/boot"
	"entrypoint/daemon"
	"entrypoint/ptyserver"
	"entrypoint/session"
	"entrypoint/submission"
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
	default:
		panic("-mode: provide a valid value ('session', 'pty', or 'submission')")
	}

	os.Exit(0)
}
