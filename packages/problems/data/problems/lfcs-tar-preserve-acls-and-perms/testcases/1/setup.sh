#!/usr/bin/env bash
set -euo pipefail

if ! getent group devs >/dev/null 2>&1; then
  groupadd devs
fi
if ! id -u builder >/dev/null 2>&1; then
  useradd -M -g devs -s /bin/bash builder
fi
if ! id -u auditor >/dev/null 2>&1; then
  useradd -M -s /usr/sbin/nologin auditor
fi

rm -rf /srv/project /srv/backups /srv/restored
mkdir -p /srv/project/configs /srv/project/reports /srv/backups /srv/restored

cat <<'EOF' > /srv/project/configs/app.conf
service=billing
env=production
EOF

cat <<'EOF' > /srv/project/reports/audit.txt
quarter=Q4
status=verified
EOF

chown -R builder:devs /srv/project
chmod 2750 /srv/project /srv/project/configs /srv/project/reports
chmod 0640 /srv/project/configs/app.conf /srv/project/reports/audit.txt
# POSIX ACLs are applied at container startup in boot.sh because OCI image
# layers do not preserve system.posix_acl_* extended attributes across pull.
