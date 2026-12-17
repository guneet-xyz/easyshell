#!/usr/bin/env bash
set -euo pipefail

mkdir -p /usr/local/sbin /etc/systemd/system/multi-user.target.wants

cat <<'EOF' > /usr/local/sbin/easyshell-lab-init.sh
#!/bin/sh
set -eu

if ! vgs vg_store >/dev/null 2>&1; then
  pvcreate -ff -y /dev/vdc
  vgcreate vg_store /dev/vdc
  lvcreate -y -L 128M -n lv_media vg_store
  mkfs.ext4 -F -q /dev/vg_store/lv_media
fi

mkdir -p /srv/media
if ! grep -qE '^[[:space:]]*/dev/vg_store/lv_media[[:space:]]+/srv/media[[:space:]]' /etc/fstab; then
  printf '/dev/vg_store/lv_media /srv/media ext4 defaults 0 2\n' >> /etc/fstab
fi

if ! mountpoint -q /srv/media; then
  mount /srv/media
fi

if [ ! -f /srv/media/keep.txt ]; then
  printf 'EASYSHELL-MEDIA-SENTINEL-2026-DO-NOT-DELETE\n' > /srv/media/keep.txt
fi
EOF
chmod 0700 /usr/local/sbin/easyshell-lab-init.sh

cat <<'EOF' > /etc/systemd/system/easyshell-lab-init.service
[Unit]
Description=EasyShell Lab Pre-Provisioned LVM Media Volume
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
