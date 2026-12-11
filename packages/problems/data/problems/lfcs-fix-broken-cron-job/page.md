# Problem Statement

A scheduled reporting job configured at `/etc/cron.d/report-sync` (calling `/usr/local/bin/report-sync.sh`) has stopped producing `/var/spool/reports/latest.txt`. Multiple defects were introduced during a recent migration, including a malformed cron drop-in, broken script permissions and Windows line endings (`CRLF`), a missing `PATH` for the helper utility `fmt-report` (installed in `/opt/reporting/bin`), and incorrect ownership on `/var/spool/reports`.

Triage and repair every defect, then execute `/usr/local/bin/report-sync.sh` as user `reportbot` so `/var/spool/reports/latest.txt` is cleanly generated. Make all changes directly inside the live container, then click **Evaluate Environment** to grade your work.

# Requirements

1. **Repair `/etc/cron.d/report-sync`**:
   - Owned by `root:root`, mode `0644`, ending with a trailing newline and LF line endings.
   - Fix the schedule line so it runs every 10 minutes as user `reportbot`:

     ```cron
     */10 * * * * reportbot /usr/local/bin/report-sync.sh
     ```

2. **Repair `/usr/local/bin/report-sync.sh`**:
   - Strip Windows `CRLF` (`\r\n`) line endings so the script uses Unix `LF` (`\n`).
   - Make the script executable by `reportbot` (e.g. `chmod 0755`).
   - Ensure `fmt-report` (under `/opt/reporting/bin`) resolves reliably under cron's minimal environment (by setting `PATH` including `/opt/reporting/bin` inside `/usr/local/bin/report-sync.sh` and/or `/etc/cron.d/report-sync`).
3. **Fix output directory ownership**:
   - Ensure `/var/spool/reports` is owned by and writable by `reportbot`.
4. **Execute the job as `reportbot`**:
   - Run `/usr/local/bin/report-sync.sh` as `reportbot` to generate `/var/spool/reports/latest.txt` owned by `reportbot`.

# Verification Checklist

Before evaluating, you can verify your setup interactively:

- `cat -A /etc/cron.d/report-sync /usr/local/bin/report-sync.sh`
- `ls -ld /var/spool/reports /usr/local/bin/report-sync.sh /opt/reporting/bin/fmt-report`
- `su -s /bin/sh reportbot -c 'env -i HOME=/home/reportbot PATH=/usr/bin:/bin /usr/local/bin/report-sync.sh'`
- `ls -l /var/spool/reports/latest.txt && cat /var/spool/reports/latest.txt`
