# Problem Statement

Schedule **`/usr/local/bin/audit-snapshot`** (which writes timestamped snapshots under **`/var/backups/audit/`**) using a native `systemd` oneshot service and persistent 15-minute calendar timer.

# Requirements

- Create **`/etc/systemd/system/audit-snapshot.service`** with a `[Unit]` `Description=` and `[Service]` setting **`Type=oneshot`** and **`ExecStart=/usr/local/bin/audit-snapshot`**.
- Create **`/etc/systemd/system/audit-snapshot.timer`** with a `[Unit]` `Description=`, `[Timer]` setting **`OnCalendar=*:0/15`** and **`Persistent=true`**, and `[Install]` with **`WantedBy=timers.target`**.
- Ensure both unit files pass `systemd` verification, reload `systemd` (`NeedDaemonReload=no`), and ensure **`audit-snapshot.timer`** is **`enabled`**, **`active`**, and scheduled to trigger `audit-snapshot.service`.
- Trigger **`audit-snapshot.service`** once so a verified snapshot appears under **`/var/backups/audit/`** and logs to `systemd-journald`.
