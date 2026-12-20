# Problem Statement

**INC-1301**: The nightly backup job (**`/etc/cron.d/sre-backup`** → **`/usr/local/bin/run-backup.sh`**) has failed for 48 hours due to a stale lockfile, script defects, and a misconfigured cron drop-in. Repair every defect and run a verified backup.

# Requirements

- Remove stale lockfile **`/var/run/sre-backup.lock`** after confirming no backup job is active.
- Fix the Bash syntax error in **`/usr/local/bin/run-backup.sh`** and make it executable.
- Fix **`/etc/cron.d/sre-backup`** (owned **`root:root`**, mode **`0644`**):
  - Include **`/opt/sre-tools/bin`** in **`PATH`** (in the cron drop-in or script) so `sre-checksum` resolves under cron.
  - Schedule **`0 2 * * * root /usr/local/bin/run-backup.sh`** (preserving the `root` username column).
- Run **`/usr/local/bin/run-backup.sh`** so **`/var/backups/sre/latest.tar.gz`** (valid gzip archive containing `/srv/app-data` files) and **`/var/backups/sre/latest.tar.gz.sha256`** (passing SHA-256 verification) are created.
