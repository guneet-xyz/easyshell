#!/usr/bin/env bash
set -euo pipefail

mkdir -p /var/backups/audit
chmod 0755 /var/backups/audit

cat <<'EOF' > /usr/local/bin/audit-snapshot
#!/usr/bin/env bash
set -euo pipefail

mkdir -p /var/backups/audit
ts="$(date -u +%Y%m%d-%H%M%S)"
out="/var/backups/audit/snapshot-${ts}-$$.log"

{
  echo "timestamp=$(date -u +%FT%TZ)"
  echo "hostname=$(hostname)"
  echo "kernel=$(uname -r)"
  echo "active_units=$(systemctl list-units --type=service --state=running --no-legend 2>/dev/null | wc -l | tr -d ' ')"
  echo "SNAPSHOT_OK"
} > "${out}"

cp "${out}" /var/backups/audit/latest.log
echo "audit-snapshot: wrote ${out}"
EOF
chmod 0755 /usr/local/bin/audit-snapshot
