#!/usr/bin/env bash
set -euo pipefail

useradd -m -s /bin/bash dana
printf 'Dana personal notes\n' > /home/dana/notes.txt
chown dana:dana /home/dana/notes.txt
chmod 0640 /home/dana/notes.txt

mkdir -p /srv/data/nested
printf 'Shared data directory documentation\n' > /srv/data/README.md
chown root:root /srv/data/README.md
chmod 0644 /srv/data/README.md

printf 'Active record\n' > /srv/data/keep.txt
chown dana:dana /srv/data/keep.txt
chmod 0640 /srv/data/keep.txt

# Orphaned files owned by deleted UID/GID 9999
printf 'Legacy log entry\n' > /srv/data/legacy.log
printf 'id,value\n1,42\n' > /srv/data/nested/old-export.csv
printf 'orphan payload\n' > /srv/data/nested/orphan.dat
chown 9999:9999 /srv/data/legacy.log /srv/data/nested/old-export.csv /srv/data/nested/orphan.dat

# Plant realistic dangerous permission flaws
chmod 0666 /etc/passwd
chown root:root /etc/shadow
chmod 0644 /etc/shadow
chown root:root /etc/gshadow
chmod 0644 /etc/gshadow
chown root:root /home/dana
chmod 0777 /home/dana
