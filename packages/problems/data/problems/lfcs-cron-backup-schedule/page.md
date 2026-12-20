# Problem Statement

Configure two recurring cron jobs for the **`backupops`** service account: a system-wide nightly backup drop-in under `/etc/cron.d/` and a per-user health-ping schedule.

# Requirements

- Ensure **`/usr/local/bin/run-backup.sh`** is executable by user **`backupops`** (e.g., mode `0755`).
- Create **`/etc/cron.d/nightly-backup`** owned by **`root:root`**, mode **`0644`**, ending with a trailing newline, scheduling **`/usr/local/bin/run-backup.sh`** as **`backupops`** daily at **`02:30`** (`30 2 * * * backupops /usr/local/bin/run-backup.sh`).
- Configure **`backupops`**'s per-user crontab to run **`/usr/local/bin/health-ping.sh`** every 15 minutes (`*/15 * * * * /usr/local/bin/health-ping.sh`, without a username column).
