#!/usr/bin/env bash
set -euo pipefail

# Dedicated archive account
useradd -r -U -s /usr/sbin/nologin archive

# Pre-existing departing user with active password and sudo membership
useradd -m -s /bin/bash -G sudo former
printf 'former:DepartingPass2026!\n' | chpasswd

mkdir -p /home/former/work/scripts
printf 'Q4 deployment notes and handoff checklist\n' > /home/former/work/report.txt
printf '#!/bin/sh\necho deploying\n' > /home/former/work/scripts/deploy.sh
chmod 0755 /home/former/work/scripts/deploy.sh
printf 'ARCHIVE_TAG=handoff-2026\n' > /home/former/work/.env.bak
chown -R former:former /home/former/work
