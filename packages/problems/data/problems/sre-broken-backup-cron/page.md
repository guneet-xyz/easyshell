# Problem Statement

You have been paged for **INC-1301**: the nightly backup job configured in `/etc/cron.d/sre-backup` and `/usr/local/bin/run-backup.sh` has not produced a backup archive for 48 hours.

Multiple failure modes have stacked up: a stale lockfile at `/var/run/sre-backup.lock`, a non-executable backup script with a Bash syntax error, and a misconfigured `/etc/cron.d/sre-backup` entry (missing `/opt/sre-tools/bin` on `PATH` and missing the `root` username column). Diagnose and fix every issue, then execute a clean backup run and verify the archive and checksum.

Make all changes inside the live container, then click **Evaluate Environment** to grade your work.

# Requirements

1. **Clear the stale lockfile**:
   - Confirm no backup process is running (`ps aux | grep run-backup`) and remove the stale `/var/run/sre-backup.lock`.
2. **Repair `/usr/local/bin/run-backup.sh`**:
   - Fix the Bash syntax error so `bash -n /usr/local/bin/run-backup.sh` passes cleanly.
   - Make `/usr/local/bin/run-backup.sh` executable (`chmod 0755`).
3. **Repair `/etc/cron.d/sre-backup`**:
   - Ensure `/etc/cron.d/sre-backup` is owned by `root:root` with mode `0644`.
   - Include `/opt/sre-tools/bin` in `PATH` (so `sre-checksum` resolves under cron).
   - Fix the `/etc/cron.d/` 6-field schedule line to run as `root` at `0 2 * * *`:
     `0 2 * * * root /usr/local/bin/run-backup.sh >> /var/log/sre-backup.log 2>&1`
4. **Run and verify the backup**:
   - Execute `/usr/local/bin/run-backup.sh` with `/opt/sre-tools/bin` in `PATH` so `/var/backups/sre/latest.tar.gz` and `/var/backups/sre/latest.tar.gz.sha256` are created and validate cleanly.

# Verification Checklist

- `bash -n /usr/local/bin/run-backup.sh`
- `ls -la /usr/local/bin/run-backup.sh /etc/cron.d/sre-backup /var/run/sre-backup.lock`
- `tar -tzf /var/backups/sre/latest.tar.gz`
- `sha256sum -c /var/backups/sre/latest.tar.gz.sha256`
