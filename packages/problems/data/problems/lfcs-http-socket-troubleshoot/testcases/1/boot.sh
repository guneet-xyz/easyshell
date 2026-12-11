#!/usr/bin/env bash
set -euo pipefail

# Inject broken /etc/hosts alias at container startup (Docker bind-mounts /etc/hosts).
printf '\n198.51.100.77 metrics.local\n' >> /etc/hosts

nohup python3 /opt/metrics-app/server.py </dev/null >/dev/null 2>&1 &

for _ in $(seq 1 30); do
  if ss -tln | grep -Eq '127\.0\.0\.1:18090[[:space:]]'; then
    exit 0
  fi
  sleep 0.1
done

echo "Metrics app failed to bind 127.0.0.1:18090" >&2
exit 1
