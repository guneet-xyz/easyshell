#!/usr/bin/env bash
set -euo pipefail

mkdir -p /usr/local/sbin /etc/systemd/system/multi-user.target.wants /var/backups

cat <<'EOF' > /usr/local/sbin/easyshell-lab-init.sh
#!/bin/sh
set -eu

if ! vgs vg_db >/dev/null 2>&1; then
  pvcreate -ff -y /dev/vdc /dev/vdd
  vgcreate vg_db /dev/vdc /dev/vdd
  lvcreate -y -L 200M -n lv_pg vg_db
  mkfs.ext4 -F -q /dev/vg_db/lv_pg
fi

mkdir -p /var/lib/pgdata /var/backups
if ! grep -qE '^[[:space:]]*/dev/vg_db/lv_pg[[:space:]]+/var/lib/pgdata[[:space:]]' /etc/fstab; then
  printf '/dev/vg_db/lv_pg /var/lib/pgdata ext4 defaults 0 2\n' >> /etc/fstab
fi

if ! mountpoint -q /var/lib/pgdata; then
  mount /var/lib/pgdata
fi

mkdir -p /var/lib/pgdata/base
if [ ! -f /var/lib/pgdata/PG_VERSION ]; then
  printf '16\n' > /var/lib/pgdata/PG_VERSION
  cat <<'PGCONF' > /var/lib/pgdata/postgresql.conf
listen_addresses = '127.0.0.1'
port = 5432
max_connections = 100
shared_buffers = 64MB
wal_level = replica
PGCONF
  printf 'LSN-0/18A4F20-CONSISTENT-2026\n' > /var/lib/pgdata/WAL_MARKER
  cat <<'CSV' > /var/lib/pgdata/base/ledger.csv
id,account,amount,currency
1001,ops-reserve,42500.00,USD
1002,infra-compute,12890.50,USD
1003,storage-pool,6400.25,USD
CSV
  cat <<'JSON' > /var/lib/pgdata/base/accounts.json
{"cluster":"pg-prod-01","tables":3,"checksum":"a91e4c77b20f"}
JSON
fi
EOF
chmod 0700 /usr/local/sbin/easyshell-lab-init.sh

cat <<'EOF' > /etc/systemd/system/easyshell-lab-init.service
[Unit]
Description=EasyShell Lab Pre-Provisioned LVM Database Volume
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
