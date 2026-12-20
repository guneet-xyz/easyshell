# Problem Statement

**INC-1278**: Deleting **`/var/log/ingest/events.log`** failed to clear a disk alert because **`/usr/local/bin/ingest-daemon`** still holds an open descriptor to the unlinked ~16 MiB inode. Reclaim the deleted inode and restore live logging without disturbing sibling daemon **`/usr/local/bin/payments-worker`**.

# Requirements

- Release the deleted **`events.log`** file descriptor (via `SIGHUP` to `ingest-daemon` or **`/usr/local/bin/restart-ingest.sh`**) so no deleted `events.log` descriptor over 1 MiB remains open.
- Keep **`/usr/local/bin/ingest-daemon`** running with an active, non-deleted file descriptor to **`/var/log/ingest/events.log`**.
- Ensure **`/var/log/ingest/events.log`** exists on disk, is non-empty, and is **`<= 1 MiB`**.
- Leave **`/usr/local/bin/payments-worker`** running untouched with its original PID.

# Notes

- An operational runbook is available at `/srv/runbooks/fd-leak-runbook.md`.
