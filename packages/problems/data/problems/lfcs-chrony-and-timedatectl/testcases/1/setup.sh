#!/usr/bin/env bash
set -euo pipefail

# Set initial non-UTC timezone so the learner switches it via timedatectl.
ln -sf /usr/share/zoneinfo/America/New_York /etc/localtime
printf 'America/New_York\n' > /etc/timezone

# Start with chrony disabled and a minimal unconfigured chrony.conf.
rm -f /etc/systemd/system/multi-user.target.wants/chrony.service \
      /etc/systemd/system/chronyd.service

mkdir -p /etc/chrony
cat <<'EOF' > /etc/chrony/chrony.conf
# Unconfigured chrony baseline
driftfile /var/lib/chrony/chrony.drift
EOF
chmod 0644 /etc/chrony/chrony.conf
