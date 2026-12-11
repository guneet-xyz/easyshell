# Problem Statement

On Linux, unlinking (`rm`) a file removes its directory entry, but the kernel does **not** free its disk blocks until every running process closes its open file descriptor to that inode.

A background worker (`/usr/local/bin/log-writer.sh`) wrote a ~12 MiB log file at `/var/log/legacy/ghost.log` and deleted the filename while keeping the file descriptor open. Your job is to track down the offending process, record its **original PID** in `/srv/storage/reclaimed.txt`, and reclaim the leaked disk space cleanly while leaving `log-writer.sh` running.

Complete all steps directly inside the live container, then click **Evaluate Environment** to grade your work.

# Requirements

1. **Locate the deleted open file**:
   - Use `lsof +L1` (or inspect `/proc/*/fd`) to find the PID and file descriptor holding `/var/log/legacy/ghost.log (deleted)` open.
2. **Record the original PID**:
   - Write the original PID (numeric PID only, single line) to `/srv/storage/reclaimed.txt` **before** restarting the worker if you choose to restart it.
3. **Reclaim the leaked disk space cleanly**:
   - Use either standard LFCS remediation method:
     - **Option A (zero-downtime truncation)**: Truncate the open file descriptor in place via `: > /proc/<pid>/fd/<fd>` (or `truncate -s 0 /proc/<pid>/fd/<fd>`).
     - **Option B (clean service restart)**: Run `/usr/local/bin/restart-log-writer.sh` to terminate the leaking process and start a clean worker instance.
4. **Keep the service healthy**:
   - Do **not** simply kill `log-writer.sh` and leave it down; `/usr/local/bin/log-writer.sh` must be running at verification time with no deleted `ghost.log` file descriptor larger than 1 MiB.

# Verification Checklist

Before evaluating, you can verify your work interactively:

- `lsof +L1` (confirm no ~12 MiB deleted `ghost.log` remains)
- `pgrep -af '/usr/local/bin/log-writer.sh'` (confirm the worker is running)
- `cat /srv/storage/reclaimed.txt` (confirm it holds the original PID)
