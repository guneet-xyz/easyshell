#!/usr/bin/env bash
set -euo pipefail

rm -rf /var/log/journal /etc/systemd/journald.conf.d/persistent.conf /etc/systemd/system/app-stack.target /etc/systemd/system/app-stack.target.wants

cat <<'EOF' > /etc/systemd/system/app-worker.service
[Unit]
Description=EasyShell Application Stack Worker
After=multi-user.target

[Service]
Type=oneshot
RemainAfterExit=yes
ExecStart=/bin/sh -c 'logger -t app-worker "app-stack worker ready"'

[Install]
WantedBy=app-stack.target
EOF
chmod 0644 /etc/systemd/system/app-worker.service
