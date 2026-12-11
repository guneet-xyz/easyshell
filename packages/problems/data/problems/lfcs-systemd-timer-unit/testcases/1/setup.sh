#!/usr/bin/env bash
set -euo pipefail

if ! id -u dbops >/dev/null 2>&1; then
  useradd -r -M -s /usr/sbin/nologin dbops
fi

mkdir -p /var/lib/dbops /etc/systemd/system/timers.target.wants
chown dbops:dbops /var/lib/dbops
chmod 0750 /var/lib/dbops

cat <<'EOF' > /usr/local/bin/db-cleanup.sh
#!/usr/bin/env bash
set -euo pipefail
date -u +"%Y-%m-%dT%H:%M:%SZ cleanup-ok" >> /var/lib/dbops/cleanup.log
EOF
chmod 0755 /usr/local/bin/db-cleanup.sh

rm -f /etc/systemd/system/db-cleanup.service \
      /etc/systemd/system/db-cleanup.timer \
      /etc/systemd/system/timers.target.wants/db-cleanup.timer
