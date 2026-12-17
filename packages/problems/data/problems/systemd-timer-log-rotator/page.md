# Problem Statement

Your security team installed a snapshot script at `/usr/local/bin/audit-snapshot` that writes timestamped host audit snapshots under `/var/backups/audit/` and logs its status to stdout.

Instead of cron, standardize this job on a native `systemd` oneshot service and calendar timer running under real PID 1 `systemd`. Author both unit files, validate them, enable and activate the timer, and run a verified live snapshot. Make all changes inside the live VM, then click **Evaluate Environment** to grade your work.

# Requirements

1. **Create `/etc/systemd/system/audit-snapshot.service`**:
   - `[Unit]` with a non-empty `Description=`.
   - `[Service]` with `Type=oneshot` and `ExecStart=/usr/local/bin/audit-snapshot`.
2. **Create `/etc/systemd/system/audit-snapshot.timer`**:
   - `[Unit]` with a non-empty `Description=`.
   - `[Timer]` with:
     - `OnCalendar=*:0/15` (every 15 minutes on the quarter-hour)
     - `Persistent=true` (so missed runs trigger after downtime)
   - `[Install]` with `WantedBy=timers.target`.
3. **Validate, reload, enable, and trigger**:
   - Confirm `systemd-analyze verify /etc/systemd/system/audit-snapshot.service /etc/systemd/system/audit-snapshot.timer` passes cleanly.
   - Run `systemctl daemon-reload` and `systemctl enable --now audit-snapshot.timer`.
   - Trigger the service once (`systemctl start audit-snapshot.service`) and confirm a snapshot appears in `/var/backups/audit/` and is logged in `journalctl -u audit-snapshot.service`.

# Verification Checklist

Before evaluating, you can inspect your live timer and snapshot output:

- `systemd-analyze verify /etc/systemd/system/audit-snapshot.service /etc/systemd/system/audit-snapshot.timer`
- `systemctl list-timers --all audit-snapshot.timer`
- `systemctl show -p Persistent,TimersCalendar audit-snapshot.timer`
- `ls -la /var/backups/audit/ && journalctl -u audit-snapshot.service --no-pager`
