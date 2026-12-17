#!/usr/bin/env bash
set -euo pipefail

# Disable atd initially so the learner enables and starts it.
rm -f /etc/systemd/system/multi-user.target.wants/atd.service

id -u opsadmin >/dev/null 2>&1 || useradd -m -s /bin/bash opsadmin
id -u contractor >/dev/null 2>&1 || useradd -m -s /bin/bash contractor

rm -f /etc/at.allow
printf 'daemon\nnobody\n' > /etc/at.deny
chmod 0640 /etc/at.deny

mkdir -p /usr/local/bin
cat <<'EOF' > /usr/local/bin/nightly-report
#!/bin/sh
date -u '+%Y-%m-%dT%H:%M:%SZ nightly-report-ok' >> /var/tmp/nightly-report.log
EOF
chmod 0755 /usr/local/bin/nightly-report
