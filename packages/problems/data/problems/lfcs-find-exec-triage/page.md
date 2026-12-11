# Problem Statement

Security and operations asked you to triage `/srv/audit/` on a Linux server. You need to generate sorted audit reports under `/srv/reports/` for SUID files, oversized files, and files owned by the decommissioned `legacy` account, then purge expired `.log` files older than 30 days under `/srv/audit/logs/` without removing recent logs or non-log files.

Complete all steps directly inside the live container, then click **Evaluate Environment** to grade your work.

# Requirements

1. **Report SUID files**: Find all regular files under `/srv/audit` with the SUID bit set (`-perm -4000`) and write their sorted absolute paths (one per line) to `/srv/reports/suid.txt`.
2. **Report oversized files**: Find all regular files under `/srv/audit` strictly larger than 2 MiB (`-size +2M`) and write their sorted absolute paths (one per line) to `/srv/reports/large.txt`.
3. **Report `legacy`-owned files**: Find all regular files under `/srv/audit` owned by user `legacy` (`-user legacy`) and write their sorted absolute paths (one per line) to `/srv/reports/legacy.txt`.
4. **Purge expired log files**: Delete all regular `.log` files under `/srv/audit/logs/` whose modification time is older than 30 days (`-mtime +30`), while preserving recent `.log` files and any non-`.log` files (such as `README.txt`).

# Verification Checklist

Before evaluating, you can verify your setup interactively:

- `cat /srv/reports/suid.txt`
- `cat /srv/reports/large.txt`
- `cat /srv/reports/legacy.txt`
- `ls -la /srv/audit/logs/`
