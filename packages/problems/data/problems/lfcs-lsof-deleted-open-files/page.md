# Problem Statement

Background worker **`/usr/local/bin/log-writer.sh`** holds an open file descriptor to deleted **`/var/log/legacy/ghost.log`** (~12 MiB), preventing the kernel from freeing its disk blocks. Record the leaking PID and reclaim the space while keeping the worker running.

# Requirements

- Locate the process holding **`/var/log/legacy/ghost.log (deleted)`** open and write its **original numeric PID** (single line) to **`/srv/storage/reclaimed.txt`** before restarting, if you restart it.
- Reclaim the leaked space—either by truncating the open file descriptor in place or by restarting cleanly via **`/usr/local/bin/restart-log-writer.sh`**—so no deleted `ghost.log` file descriptor over 1 MiB remains open and `/var/log/legacy/ghost.log` does not remain over 1 MiB on disk.
- Keep **`/usr/local/bin/log-writer.sh`** running cleanly at evaluation time.
