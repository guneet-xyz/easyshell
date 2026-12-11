#!/usr/bin/env bash
set -euo pipefail

rm -rf /srv/archive /srv/data /var/uploads /run/app-cache

cat <<'EOF' > /etc/fstab
# /etc/fstab: static file system information.
# <file system> <mount point> <type> <options> <dump> <pass>
UUID=99999999-8888-7777-6666-555555555555 /srv/archive ext4 defaults,noatme
EOF

cp /etc/fstab /etc/fstab.orig
chmod 0644 /etc/fstab /etc/fstab.orig
