# Problem Statement

Before rolling out a production configuration change, you need to clean up `/etc/app/service.conf`. The file currently contains comments, blank lines, duplicate keys, outdated values, and a deprecated `[legacy]` section. Make an exact backup of the original file first, then edit `/etc/app/service.conf` in place using `vim`, `nano`, `sed`, or `awk` so only the clean production `[service]` configuration remains.

Complete all edits directly inside the live container, then click **Evaluate Environment** to grade your work.

# Requirements

1. **Create an unmodified backup**: Copy the original `/etc/app/service.conf` to `/etc/app/service.conf.bak` before making any edits.
2. **Remove comments, blank lines, and deprecated section**:
   - Remove all comment lines (starting with `#`) and all blank lines from `/etc/app/service.conf`.
   - Remove the entire trailing `[legacy]` section (header and all keys under it).
3. **Eliminate duplicate keys**: Ensure every key under `[service]` appears **exactly once** (remove duplicate `port` and `log_level` entries).
4. **Apply production values** (keeping the `key = value` format under `[service]`):
   - `name = orders-api`
   - `port = 8443` (changed from `3000`)
   - `host = 0.0.0.0`
   - `log_level = warn` (changed from `debug`)
   - `tls_enabled = true` (changed from `false`)
   - `workers = 4`

# Verification Checklist

Before evaluating, you can verify your setup interactively:

- `diff -u /etc/app/service.conf.bak /etc/app/service.conf`
- `cat -n /etc/app/service.conf`
- `grep -nE '^#|\[legacy\]|^[[:space:]]*$' /etc/app/service.conf` (should print nothing)
