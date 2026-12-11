#!/usr/bin/env bash
set -euo pipefail

mkdir -p /etc/health /srv/health-fixtures /usr/local/bin /var/log
rm -f /usr/local/bin/check-targets.sh /var/log/target-health.log

truncate -s 40 /srv/health-fixtures/app.conf
truncate -s 150 /srv/health-fixtures/metrics.json
truncate -s 10 /srv/health-fixtures/tiny.dat

cat <<'EOF' > /etc/health/targets.conf
# Format: <name>:<path_to_file>:<min_bytes>

app-config:/srv/health-fixtures/app.conf:20
metrics-dump:/srv/health-fixtures/metrics.json:100
# Disabled target below
# old-service:/srv/health-fixtures/old.dat:10
empty-check:/srv/health-fixtures/tiny.dat:64
EOF
