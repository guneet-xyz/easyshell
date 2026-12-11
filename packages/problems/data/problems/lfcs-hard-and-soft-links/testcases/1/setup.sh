#!/usr/bin/env bash
set -euo pipefail

rm -rf /srv/links
mkdir -p /srv/links/releases/v1 /srv/links/releases/v2 /srv/links/broken

printf 'easyshell-app-binary-v2.0\n' > /srv/links/app.bin
chmod 0755 /srv/links/app.bin

printf 'release v1 notes\n' > /srv/links/releases/v1/README.txt
printf 'release v2 notes\n' > /srv/links/releases/v2/README.txt

# Valid entries under /srv/links/broken that must be preserved
printf 'keep this audit note\n' > /srv/links/broken/keep.txt
ln -s /srv/links/releases/v1/README.txt /srv/links/broken/valid-v1.lnk

# Broken (dangling) symlinks that must be removed
ln -s /srv/links/nonexistent/config.yaml /srv/links/broken/old-config.lnk
ln -s /srv/links/releases/v0/libapp.so /srv/links/broken/stale-lib.lnk
