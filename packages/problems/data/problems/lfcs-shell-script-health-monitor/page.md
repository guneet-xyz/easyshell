# Problem Statement

Create an executable Bash health-check script at **`/usr/local/bin/check-targets.sh`** that validates colon-delimited file targets (`<name>:<path_to_file>:<min_bytes>`), reports pass/fail status, logs per-run summaries, and returns accurate exit codes.

# Requirements

- Create **`/usr/local/bin/check-targets.sh`** with mode **`0755`**, shebang `#!/usr/bin/env bash` or `#!/bin/bash`, and valid Bash syntax.
- Accept an optional config path in **`$1`**, defaulting to **`/etc/health/targets.conf`** (exit non-zero if missing or unreadable).
- Ignore blank/whitespace-only lines and `#` comment lines (including indented comments). For each `<name>:<path_to_file>:<min_bytes>` line:
  - Print **`OK <name>`** if `<path_to_file>` is a regular file with byte size `>= min_bytes`; otherwise print **`FAIL <name>`**.
- **Append** (do not overwrite) one summary line per run to **`/var/log/target-health.log`** containing **`passed=<N>`** and **`failed=<M>`**.
- Exit **`0`** if all active entries pass (`failed == 0`), or **`1`** if any fail (`failed > 0`).
