package main

import (
	"entrypoint/boot"
	"entrypoint/daemon"
	"entrypoint/ptyserver"
	"entrypoint/session"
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
	default:
		panic("-mode: provide a valid value ('session' or 'pty')")
	}

	os.Exit(0)
}
