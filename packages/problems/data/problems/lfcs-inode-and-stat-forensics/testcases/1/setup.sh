#!/usr/bin/env bash
set -euo pipefail

rm -rf /srv/forensics
mkdir -p /srv/forensics/docs /srv/forensics/cache /srv/forensics/archive /srv/forensics/incoming

# Plain text files
printf 'forensics documentation\n' > /srv/forensics/docs/readme.txt
printf 'release changelog notes\n' > /srv/forensics/archive/changelog.txt
printf 'incident summary placeholder\n' > /srv/forensics/incoming/summary.txt

# Disguised shell script named notes.txt (non-executable mode so file(1) is needed)
cat <<'EOF' > /srv/forensics/docs/notes.txt
#!/bin/bash
# disguised probe script
echo "forensics payload check"
EOF
chmod 0644 /srv/forensics/docs/notes.txt

# Anchor file + 2 hardlinks across subdirectories + 1 identical-content copy (different inode)
printf 'forensic-anchor-payload-v1\n' > /srv/forensics/anchor.dat
ln /srv/forensics/anchor.dat /srv/forensics/cache/mirror-a.dat
ln /srv/forensics/anchor.dat /srv/forensics/archive/mirror-b.dat
cp /srv/forensics/anchor.dat /srv/forensics/incoming/copy-not-hardlink.dat

# Newest regular file
printf 'latest packet capture metadata\n' > /srv/forensics/incoming/latest-capture.dat

# Deterministic timestamps on all pre-existing files
touch -d '2026-02-01 08:00:00 UTC' /srv/forensics/docs/readme.txt
touch -d '2026-03-15 11:00:00 UTC' /srv/forensics/archive/changelog.txt
touch -d '2026-04-10 09:00:00 UTC' /srv/forensics/docs/notes.txt
touch -d '2026-05-20 12:00:00 UTC' /srv/forensics/incoming/summary.txt
touch -d '2026-06-15 10:00:00 UTC' /srv/forensics/anchor.dat
touch -d '2026-07-01 10:00:00 UTC' /srv/forensics/incoming/copy-not-hardlink.dat
touch -d '2026-11-20 14:30:00 UTC' /srv/forensics/incoming/latest-capture.dat
