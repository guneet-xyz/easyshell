package boot

import (
	"fmt"
	"os"
	"os/exec"
)

var bootScripts = []string{
	"/easyshell-problem-boot.sh",
	"/easyshell-testcase-boot.sh",
}

// Run executes optional problem/testcase boot scripts synchronously before the
// container starts serving a session, PTY, or submission, then deletes each
// script. This allows labs to apply runtime-only filesystem state (such as
// POSIX ACLs or xattrs) that OCI image layers do not preserve across registry
// push/pull.
func Run() {
	for _, scriptPath := range bootScripts {
		info, err := os.Stat(scriptPath)
		if err != nil {
			if os.IsNotExist(err) {
				continue
			}
			panic(fmt.Sprintf("failed to stat boot script %s: %v", scriptPath, err))
		}
		if info.IsDir() {
			panic(fmt.Sprintf("boot script path %s is a directory", scriptPath))
		}

		cmd := exec.Command(scriptPath)
		output, err := cmd.CombinedOutput()
		if err != nil {
			panic(fmt.Sprintf("boot script %s failed: %v\n%s", scriptPath, err, string(output)))
		}

		_ = os.Remove(scriptPath)
	}
}
