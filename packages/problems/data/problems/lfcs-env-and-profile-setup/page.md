# Problem Statement

Operations tools are installed under **`/opt/ops-tools/bin`** (including **`ops-check`**). Configure persistent system-wide shell profile and PAM environment defaults so every login session (including **`opsuser`**) receives consistent variables and `PATH`.

# Requirements

- Create **`/etc/profile.d/ops-env.sh`** owned by **`root:root`**, mode **`0644`**, with valid Bash syntax that:
  - Adds **`/opt/ops-tools/bin`** to **`PATH`** without overwriting existing directories, and exports **`PATH`**.
  - Exports **`OPS_ENV=production`** and **`EDITOR=/usr/bin/vim`**.
- Update **`/etc/environment`** using plain `KEY=VALUE` syntax (no `export`) to add **`APP_REGION=us-east-1`** while preserving existing entries (such as `PATH=...`).
- Fresh login sessions for **`opsuser`** must resolve and run **`ops-check`** from `PATH`, export `OPS_ENV=production` and `EDITOR=/usr/bin/vim`, and load `APP_REGION=us-east-1` via PAM.
