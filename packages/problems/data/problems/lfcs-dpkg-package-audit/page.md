# Problem Statement

An offline operations diagnostics package has been staged locally at `/srv/packages/ops-diag_1.2.0_all.deb`.

Install the local `.deb` package using `dpkg`, verify that its installed binary works, and run `dpkg` / `dpkg-query` audits to generate `/srv/ops/pkg-audit.txt`. Make all changes directly inside the live container, then click **Evaluate Environment** to grade your work.

# Requirements

1. **Install `/srv/packages/ops-diag_1.2.0_all.deb`**:
   - Use `dpkg -i /srv/packages/ops-diag_1.2.0_all.deb` so the package is properly registered in the local Debian package database (`install ok installed`).
2. **Verify the installed binary**:
   - Confirm `/usr/local/bin/ops-diag` executes cleanly and prints its version status (`ops-diag 1.2.0 ok`).
3. **Write `/srv/ops/pkg-audit.txt`**:
   - Use `dpkg -S`, `dpkg-query`, and `dpkg -L` to populate `/srv/ops/pkg-audit.txt` with:
     - `JQ_PKG=<package-name>` — the exact Debian package name owning `/usr/bin/jq` (name only, without `: /usr/bin/jq`).
     - `OPS_DIAG_VERSION=<version>` — the exact installed version of `ops-diag`.
     - The paths of the files installed by `ops-diag` (one absolute path per line, as reported by `dpkg -L ops-diag`, either all lines or filtered to regular files).

   Example layout:

   ```text
   JQ_PKG=<package>
   OPS_DIAG_VERSION=<version>
   /etc/ops-diag.conf
   /usr/local/bin/ops-diag
   ```

# Verification Checklist

Before evaluating, you can verify your setup interactively:

- `dpkg -s ops-diag`
- `/usr/local/bin/ops-diag`
- `dpkg -S /usr/bin/jq`
- `dpkg -L ops-diag`
- `cat /srv/ops/pkg-audit.txt`
