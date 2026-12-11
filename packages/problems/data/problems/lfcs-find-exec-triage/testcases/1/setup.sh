#!/usr/bin/env bash
set -euo pipefail

if ! id -u legacy >/dev/null 2>&1; then
  useradd -M -s /usr/sbin/nologin legacy
fi

rm -rf /srv/audit /srv/reports
mkdir -p /srv/audit/bin /srv/audit/data /srv/audit/logs /srv/audit/legacy /srv/audit/misc /srv/reports

# SUID targets and distractors
printf '#!/bin/sh\necho helper\n' > /srv/audit/bin/helper-suid
chmod 4755 /srv/audit/bin/helper-suid

printf '#!/bin/sh\necho diag\n' > /srv/audit/misc/diag-suid
chmod 4750 /srv/audit/misc/diag-suid

printf '#!/bin/sh\necho normal\n' > /srv/audit/bin/normal-tool
chmod 0755 /srv/audit/bin/normal-tool

printf '#!/bin/sh\necho sgid\n' > /srv/audit/bin/sgid-only
chmod 2755 /srv/audit/bin/sgid-only

# Oversized targets (> 2 MiB) and distractors (< 2 MiB)
truncate -s 3M /srv/audit/data/dump-big.bin
truncate -s 2600K /srv/audit/misc/archive-big.dat
truncate -s 1500K /srv/audit/data/medium.bin
truncate -s 100K /srv/audit/data/small.dat

# Files owned by legacy
printf '#!/bin/sh\necho legacy-job\n' > /srv/audit/legacy/old-job.sh
chown legacy:legacy /srv/audit/legacy/old-job.sh

printf 'migrated note\n' > /srv/audit/misc/orphan-note.txt
chown legacy:legacy /srv/audit/misc/orphan-note.txt

# Log files (old vs recent + old non-log file)
printf 'old app log\n' > /srv/audit/logs/app-2025.log
printf 'old worker log\n' > /srv/audit/logs/worker-old.log
printf 'current app log\n' > /srv/audit/logs/app-current.log
printf 'recent worker log\n' > /srv/audit/logs/worker-recent.log
printf 'log directory documentation\n' > /srv/audit/logs/README.txt

touch -d '45 days ago' /srv/audit/logs/app-2025.log
touch -d '60 days ago' /srv/audit/logs/worker-old.log
touch -d '5 days ago' /srv/audit/logs/app-current.log
touch -d '10 days ago' /srv/audit/logs/worker-recent.log
touch -d '60 days ago' /srv/audit/logs/README.txt
