# Problem Statement

Database operations wants to replace a legacy cron script with a systemd timer pair that runs `/usr/local/bin/db-cleanup.sh` as user `dbops` every morning at `03:15:00`, catches up missed runs after downtime, and spreads load with a 5-minute randomized delay.

Create both `/etc/systemd/system/db-cleanup.service` and `/etc/systemd/system/db-cleanup.timer`, enable the timer under `timers.target.wants`, and confirm both units pass `systemd-analyze verify`. Make all changes directly inside the live container, then click **Evaluate Environment** to grade your work.

# Requirements

1. **Create `/etc/systemd/system/db-cleanup.service`**:
   - **`[Unit]`**: non-empty `Description=`.
   - **`[Service]`**:
     - `Type=oneshot`
     - `User=dbops`
     - `ExecStart=/usr/local/bin/db-cleanup.sh`
2. **Create `/etc/systemd/system/db-cleanup.timer`**:
   - **`[Unit]`**: non-empty `Description=`.
   - **`[Timer]`**:
     - `OnCalendar=*-*-* 03:15:00`
     - `Persistent=true`
     - `RandomizedDelaySec=5m`
   - **`[Install]`**:
     - `WantedBy=timers.target`
3. **Enable the timer unit**:
   - Create the enablement symlink at `/etc/systemd/system/timers.target.wants/db-cleanup.timer` pointing to `/etc/systemd/system/db-cleanup.timer` (via `systemctl enable db-cleanup.timer` or `ln -s`).
4. **Validate both units**:
   - Confirm `systemd-analyze verify /etc/systemd/system/db-cleanup.service /etc/systemd/system/db-cleanup.timer` succeeds with exit code `0`.

# Verification Checklist

Before evaluating, you can verify your setup interactively:

- `cat /etc/systemd/system/db-cleanup.service`
- `cat /etc/systemd/system/db-cleanup.timer`
- `ls -l /etc/systemd/system/timers.target.wants/db-cleanup.timer`
- `systemd-analyze calendar '*-*-* 03:15:00'`
- `systemd-analyze verify /etc/systemd/system/db-cleanup.service /etc/systemd/system/db-cleanup.timer`
