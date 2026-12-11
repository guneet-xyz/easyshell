#!/usr/bin/env bash
set -euo pipefail

rm -rf /srv/swap /srv/images
mkdir -p /srv/swap /srv/images

if [ ! -s /etc/fstab ]; then
  cat <<'EOF' > /etc/fstab
# /etc/fstab: static file system information.
# <file system> <mount point> <type> <options> <dump> <pass>
EOF
fi
chmod 0644 /etc/fstab
