#!/usr/bin/env bash
set -euo pipefail

mkdir -p /usr/local/sbin /etc/systemd/system/multi-user.target.wants

cat <<'EOF' > /usr/local/sbin/easyshell-lab-init.sh
#!/bin/sh
set -eu

if [ -f /var/lib/easyshell-archive-init.done ]; then
  exit 0
fi

mkfs.ext4 -F -q -L archive /dev/vdc

mkdir -p /tmp/.init-archive
mount /dev/vdc /tmp/.init-archive
mkdir -p /tmp/.init-archive/records
cat <<'JSON' > /tmp/.init-archive/manifest.json
{"archive_id":"arc-2026-q4","checksum":"7f3c9b12e4a0d8c1","records":4096,"status":"verified"}
JSON
printf 'BATCH-01-INTEGRITY-OK\n' > /tmp/.init-archive/records/batch-01.txt
sync
umount /tmp/.init-archive
rmdir /tmp/.init-archive

# Flag the ext4 superblock as "clean with errors" (EXT2_ERROR_FS = 0x0002)
debugfs -w -R 'set_super_value state 2' /dev/vdc >/dev/null 2>&1

rm -rf /mnt/archive
if ! grep -qE '[[:space:]]/mnt/archive[[:space:]]' /etc/fstab; then
  printf 'UUID=00000000-dead-beef-0000-111122223333 /mnt/archive ext4 defaults,noatme,invalidopt 0 2\n' >> /etc/fstab
fi

mkdir -p /var/lib
: > /var/lib/easyshell-archive-init.done
EOF
chmod 0700 /usr/local/sbin/easyshell-lab-init.sh

cat <<'EOF' > /etc/systemd/system/easyshell-lab-init.service
[Unit]
Description=EasyShell Lab Broken fstab and Dirty ext4 Scenario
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
