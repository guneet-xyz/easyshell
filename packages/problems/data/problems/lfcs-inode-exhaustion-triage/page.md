# Problem Statement

A malfunctioning mail relay flooded **`/var/spool/mailqueue`** and its subdirectories with 1,500 tiny stale `*.tmp` files alongside critical `*.msg` messages, triggering inode exhaustion alerts. Purge only the stale files and record the cleanup summary.

# Requirements

- Delete all stale **`*.tmp`** regular files under **`/var/spool/mailqueue`** and its subdirectories (`incoming`, `retry`, `archive`).
- Preserve all 12 critical **`*.msg`** files and the **`incoming`**, **`retry`**, and **`archive`** subdirectories untouched (leaving exactly 12 regular files under `/var/spool/mailqueue`).
- Write **`/srv/storage/inode-report.txt`** in exact `KEY=VALUE` format:
  - `DIRECTORY=/var/spool/mailqueue`
  - `REMAINING_FILES=<count>`
