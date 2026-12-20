# Problem Statement

Audit **`/srv/audit/`** by generating three sorted file-triage reports under **`/srv/reports/`**, then purge expired logs under **`/srv/audit/logs/`** without touching recent logs or non-log files.

# Requirements

- Write sorted absolute paths (one per line) of matching regular files under **`/srv/audit`** to:
  - **`/srv/reports/suid.txt`**: files with the SUID bit set.
  - **`/srv/reports/large.txt`**: files strictly larger than 2 MiB.
  - **`/srv/reports/legacy.txt`**: files owned by user **`legacy`**.
- Delete all regular **`.log`** files under **`/srv/audit/logs/`** last modified more than 30 days ago while preserving recent `.log` files and non-`.log` files (such as `README.txt`).
