# Problem Statement

Operations needs a reusable Bash health-check script at `/usr/local/bin/check-targets.sh` that verifies critical files declared in a colon-delimited configuration file (defaulting to `/etc/health/targets.conf`). Each active line has the format `<name>:<path_to_file>:<min_bytes>`. Your script must skip blank and `#` comment lines, verify each target exists as a regular file with byte size `>= min_bytes`, print `OK <name>` or `FAIL <name>`, append a summary line to `/var/log/target-health.log`, and return exit code `0` only when all targets pass.

Write and test the script directly inside the live container, then click **Evaluate Environment** to grade your work.

# Requirements

1. **Create an executable Bash script at `/usr/local/bin/check-targets.sh`**:
   - Must start with `#!/usr/bin/env bash` or `#!/bin/bash`.
   - Must have permissions `0755` (`chmod 0755 /usr/local/bin/check-targets.sh`) and pass `bash -n`.
2. **Support optional config argument `$1`**:
   - Accept an optional config file path as the first positional argument (`$1`).
   - Default to `/etc/health/targets.conf` when no argument is provided.
   - Exit with a non-zero status if the config file does not exist or is unreadable.
3. **Parse config and evaluate each target**:
   - Skip empty/whitespace-only lines and comment lines beginning with `#` (including optional leading whitespace).
   - For each `<name>:<path_to_file>:<min_bytes>` line:
     - If `<path_to_file>` exists as a regular file (`-f`) and its size in bytes is `>= min_bytes`, print `OK <name>` to stdout.
     - Otherwise (missing file or size `< min_bytes`), print `FAIL <name>` to stdout.
4. **Append summary to `/var/log/target-health.log`**:
   - On every invocation, **append** (`>>`, do not overwrite) a single summary line to `/var/log/target-health.log` containing `passed=<N>` and `failed=<M>` (for example, `2026-12-11T00:00:00Z passed=2 failed=1`).
5. **Return accurate exit codes**:
   - Exit `0` if every active entry passed (`failed == 0`).
   - Exit `1` if one or more entries failed (`failed > 0`).

# Verification Checklist

Before evaluating, you can verify your setup interactively:

- `stat -c '%a' /usr/local/bin/check-targets.sh && bash -n /usr/local/bin/check-targets.sh`
- `/usr/local/bin/check-targets.sh; echo "exit=$?"` (with default `/etc/health/targets.conf`, should print `OK app-config`, `OK metrics-dump`, `FAIL empty-check` and `exit=1`)
- `tail -n 5 /var/log/target-health.log`
