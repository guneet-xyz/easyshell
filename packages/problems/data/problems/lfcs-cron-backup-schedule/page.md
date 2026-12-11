# Problem Statement

The operations team needs two recurring scheduled tasks for the `backupops` service account:

1. A system-wide cron drop-in at `/etc/cron.d/nightly-backup` running `/usr/local/bin/run-backup.sh` every morning at `02:30` as user `backupops`.
2. A per-user crontab entry for `backupops` running `/usr/local/bin/health-ping.sh` every 15 minutes.

Make all changes directly inside the live container, then click **Evaluate Environment** to grade your work.

# Requirements

1. **Make `/usr/local/bin/run-backup.sh` executable**:
   - Ensure the `backupops` user has execute permission on `/usr/local/bin/run-backup.sh` (for example, mode `0755`).
2. **Create `/etc/cron.d/nightly-backup`**:
   - Owned by `root:root` with mode `0644`.
   - Must end with a trailing newline.
   - Include a cron entry scheduling `/usr/local/bin/run-backup.sh` as user `backupops` daily at `02:30`:

     ```cron
     30 2 * * * backupops /usr/local/bin/run-backup.sh
     ```

3. **Configure the `backupops` user crontab**:
   - Add an active crontab entry for `backupops` (`crontab -u backupops`) running `/usr/local/bin/health-ping.sh` every 15 minutes:

     ```cron
     */15 * * * * /usr/local/bin/health-ping.sh
     ```

   - Remember that per-user crontabs do **not** include a username column.

# Verification Checklist

Before evaluating, you can verify your setup interactively:

- `ls -l /usr/local/bin/run-backup.sh /etc/cron.d/nightly-backup`
- `cat /etc/cron.d/nightly-backup`
- `crontab -u backupops -l`
- `su -s /bin/bash backupops -c '/usr/local/bin/run-backup.sh'`
