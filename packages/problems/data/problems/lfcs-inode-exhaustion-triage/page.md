# Problem Statement

Monitoring alerts report rapid inode consumption under `/var/spool`, even though `df -h` still shows plenty of free disk space. A malfunctioning mail relay has flooded `/var/spool/mailqueue` (including its subdirectories) with 1,500 tiny stale `*.tmp` files alongside critical `*.msg` messages.

Your job is to locate the offending queue directory, safely remove **only** the stale `*.tmp` files without hitting shell argument-length (`ARG_MAX`) limits, preserve every critical `*.msg` file and subdirectory intact, and record your findings in `/srv/storage/inode-report.txt`.

Complete all steps directly inside the live container, then click **Evaluate Environment** to grade your work.

# Requirements

1. **Triage inode usage under `/var/spool`**:
   - Inspect file counts across `/var/spool` subdirectories (using `find`, `du --inodes`, or `stat`) to confirm `/var/spool/mailqueue` is the offending directory.
2. **Safely delete only stale `*.tmp` files**:
   - Remove all 1,500 `*.tmp` regular files under `/var/spool/mailqueue` and its subdirectories (`incoming`, `retry`, `archive`) using `find ... -delete` or `find ... -exec rm -f {} +`.
3. **Preserve all critical `*.msg` files and subdirectories**:
   - Do **not** delete, move, or alter any `*.msg` files or the subdirectories `/var/spool/mailqueue/incoming`, `/var/spool/mailqueue/retry`, and `/var/spool/mailqueue/archive`.
4. **Write the cleanup report**:
   - Create `/srv/storage/inode-report.txt` containing the cleaned directory path and the remaining regular file count in exact `KEY=VALUE` format:
     ```
     DIRECTORY=/var/spool/mailqueue
     REMAINING_FILES=<count>
     ```

# Verification Checklist

Before evaluating, you can verify your work interactively:

- `du --inodes -d 2 /var/spool | sort -n`
- `find /var/spool/mailqueue -type f -name '*.tmp' | wc -l` (should be `0`)
- `find /var/spool/mailqueue -type f -name '*.msg' | wc -l` (should be `12`)
- `cat /srv/storage/inode-report.txt`
