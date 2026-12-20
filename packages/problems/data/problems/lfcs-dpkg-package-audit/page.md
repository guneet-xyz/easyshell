# Problem Statement

Install the locally staged Debian package **`/srv/packages/ops-diag_1.2.0_all.deb`**, confirm its binary runs properly, and write a package audit summary to **`/srv/ops/pkg-audit.txt`**.

# Requirements

- Install **`/srv/packages/ops-diag_1.2.0_all.deb`** so package **`ops-diag`** (`1.2.0`) is registered as **`install ok installed`** in the Debian package database.
- Confirm **`/usr/local/bin/ops-diag`** is executable and outputs **`ops-diag 1.2.0 ok`**.
- Create **`/srv/ops/pkg-audit.txt`** containing:
  - `JQ_PKG=<package-name>` — the exact Debian package name owning **`/usr/bin/jq`** (name only).
  - `OPS_DIAG_VERSION=<version>` — the exact installed version of **`ops-diag`**.
  - The absolute paths of files installed by **`ops-diag`** (one per line, including `/etc/ops-diag.conf` and `/usr/local/bin/ops-diag`).
