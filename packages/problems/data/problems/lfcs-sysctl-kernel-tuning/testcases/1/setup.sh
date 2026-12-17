#!/usr/bin/env bash
set -euo pipefail

mkdir -p /usr/local/sbin /etc/sysctl.d /etc/systemd/system/multi-user.target.wants

rm -f /etc/sysctl.d/99-production.conf

cat <<'EOF' > /usr/local/sbin/easyshell-lab-init.sh
#!/bin/sh
set -eu

if [ ! -f /var/lib/easyshell-sysctl-init.done ]; then
  sysctl -q -w net.core.somaxconn=512
  sysctl -q -w vm.swappiness=60
  sysctl -q -w fs.file-max=524288
  sysctl -q -w net.ipv4.tcp_syncookies=0
  mkdir -p /var/lib
  : > /var/lib/easyshell-sysctl-init.done
fi
EOF
chmod 0700 /usr/local/sbin/easyshell-lab-init.sh

cat <<'EOF' > /etc/systemd/system/easyshell-lab-init.service
[Unit]
Description=EasyShell Lab Initial Non-Tuned Kernel Sysctl Baseline
After=local-fs.target
Before=easyshell-vm-agent.service

[Service]
Type=oneshot
RemainAfterExit=yes
ExecStart=/usr/local/sbin/easyshell-lab-init.sh

[Install]
WantedBy=multi-user.target
EOF
chmod 0644 /etc/systemd/system/easyshell-lab-init.service
ln -sf /etc/systemd/system/easyshell-lab-init.service /etc/systemd/system/multi-user.target.wants/easyshell-lab-init.service
