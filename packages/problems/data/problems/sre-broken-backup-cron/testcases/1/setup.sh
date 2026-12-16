#!/usr/bin/env bash
set -euo pipefail

mkdir -p /srv/app-data /var/backups/sre /opt/sre-tools/bin /srv/runbooks /var/log

cat <<'EOF' > /srv/app-data/config.yml
service: billing-core
region: us-east-1
retention_days: 30
EOF

cat <<'EOF' > /srv/app-data/ledger.csv
id,account,amount_cents
1001,acct-alpha,45000
1002,acct-beta,129900
EOF

cat <<'EOF' > /srv/app-data/users.json
{"admins":["alice","bob"],"active_users":42}
EOF

cat <<'EOF' > /opt/sre-tools/bin/sre-checksum
#!/usr/bin/env bash
set -euo pipefail
target="${1:?usage: sre-checksum <file>}"
sha256sum "$target" > "${target}.sha256"
EOF
chmod 0755 /opt/sre-tools/bin/sre-checksum

# Intentionally broken backup script: non-executable (0644) and missing 'then' in if-statement
cat <<'EOF' > /usr/local/bin/run-backup.sh
#!/usr/bin/env bash
set -euo pipefail

LOCKFILE="/var/run/sre-backup.lock"
SRC_DIR="/srv/app-data"
BACKUP_DIR="/var/backups/sre"
ARCHIVE="${BACKUP_DIR}/latest.tar.gz"

if [ -f "$LOCKFILE" ]; then
  echo "Backup aborted: lockfile ${LOCKFILE} already exists (PID $(cat "$LOCKFILE" 2>/dev/null || echo unknown))" >&2
  exit 1
fi

echo "$$" > "$LOCKFILE"
trap 'rm -f "$LOCKFILE"' EXIT

if [ ! -d "$BACKUP_DIR" ]; mkdir -p "$BACKUP_DIR"; fi

tar -czf "$ARCHIVE" -C "$SRC_DIR" .
sre-checksum "$ARCHIVE"
echo "$(date -u +%FT%TZ) backup complete: ${ARCHIVE}"
EOF
chown root:root /usr/local/bin/run-backup.sh
chmod 0644 /usr/local/bin/run-backup.sh

# Intentionally broken /etc/cron.d/sre-backup: missing /opt/sre-tools/bin in PATH and missing 'root' user column
cat <<'EOF' > /etc/cron.d/sre-backup
SHELL=/bin/bash
PATH=/usr/bin:/bin
0 2 * * * /usr/local/bin/run-backup.sh >> /var/log/sre-backup.log 2>&1
EOF
chown root:root /etc/cron.d/sre-backup
chmod 0644 /etc/cron.d/sre-backup

cat <<'EOF' > /var/log/sre-backup.log
2026-12-15T02:00:01Z cron error: bad username /usr/local/bin/run-backup.sh
2026-12-16T02:00:01Z backup failed: permission denied / stale lockfile / syntax error
EOF

cat <<'EOF' > /srv/runbooks/backup-cron-incident.md
# INC-1301: Nightly Backup Cron Job Failed for 48 Hours

- **Schedule:** `/etc/cron.d/sre-backup` must run `/usr/local/bin/run-backup.sh` daily at `02:00` (`0 2 * * *`) as `root`.
- **Helper Tool:** `/opt/sre-tools/bin/sre-checksum` must be reachable on `PATH` inside `/etc/cron.d/sre-backup` (or inside `run-backup.sh`).
- **Lockfile:** `/var/run/sre-backup.lock` was left behind by a crashed run (verify no backup process is active before removing it).
- **Expected Output:** `/var/backups/sre/latest.tar.gz` containing `/srv/app-data` files plus a valid `/var/backups/sre/latest.tar.gz.sha256`.
EOF
