# Problem Statement

You have been paged for **INC-1278**: someone manually deleted `/var/log/ingest/events.log` to reclaim disk space, yet the storage alert did not clear because a running daemon still holds an open file descriptor to the unlinked 16 MiB inode.

Two daemons are currently running on this host: `ingest-daemon` and a healthy sibling service `payments-worker`. Use `lsof +L1` (or `/proc/<pid>/fd`) to locate the leaking process, trigger a clean log reopen (`SIGHUP` or controlled restart per `/srv/runbooks/fd-leak-runbook.md`), and make sure you do **not** disturb `payments-worker`.

Make all changes inside the live container, then click **Evaluate Environment** to grade your work.

# Requirements

1. **Locate the deleted open file descriptor**:
   - Use `lsof +L1` or inspect `/proc/<pid>/fd` to find which daemon is holding `/var/log/ingest/events.log (deleted)` open.
2. **Release the deleted inode and reopen `/var/log/ingest/events.log` cleanly**:
   - Send `SIGHUP` (`kill -HUP <pid>`) to `/usr/local/bin/ingest-daemon` so it closes the deleted descriptor and opens a fresh `/var/log/ingest/events.log` (or run `/usr/local/bin/restart-ingest.sh` per the runbook).
3. **Confirm `ingest-daemon` stays running with a fresh log**:
   - Verify `/usr/local/bin/ingest-daemon` is running, holds a live (non-deleted) open FD to `/var/log/ingest/events.log`, and `/var/log/ingest/events.log` exists and is non-empty (`<= 1 MiB`).
4. **Preserve the healthy sibling daemon**:
   - Leave `/usr/local/bin/payments-worker` running untouched with its original PID.

# Verification Checklist

- `lsof +L1`
- `pgrep -af 'ingest-daemon|payments-worker'`
- `ls -lh /var/log/ingest/events.log`
- `ls -l /proc/$(pgrep -f '/usr/local/bin/ingest-daemon' | head -n 1)/fd`
