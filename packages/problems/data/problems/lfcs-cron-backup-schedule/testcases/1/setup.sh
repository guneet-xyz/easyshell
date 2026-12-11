#!/usr/bin/env bash
set -euo pipefail

if ! id -u backupops >/dev/null 2>&1; then
  useradd -m -s /bin/bash backupops
fi

mkdir -p /var/backups/ops
chown -R backupops:backupops /var/backups/ops
chmod 0750 /var/backups/ops

cat <<'EOF' > /usr/local/bin/run-backup.sh
#!/usr/bin/env bash
set -euo pipefail
date -u +"%Y-%m-%dT%H:%M:%SZ backup-ok" >> /var/backups/ops/backup.log
EOF

cat <<'EOF' > /usr/local/bin/health-ping.sh
#!/usr/bin/env bash
set -euo pipefail
date -u +"%Y-%m-%dT%H:%M:%SZ ping-ok" >> /var/backups/ops/health.log
EOF

# Intentionally leave run-backup.sh non-executable for the learner to fix
chmod 0644 /usr/local/bin/run-backup.sh
chmod 0755 /usr/local/bin/health-ping.sh

rm -f /etc/cron.d/nightly-backup
crontab -u backupops -r 2>/dev/null || true
