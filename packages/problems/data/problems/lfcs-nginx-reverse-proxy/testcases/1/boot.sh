#!/usr/bin/env bash
set -euo pipefail

nohup python3 /opt/upstream/app.py </dev/null >/dev/null 2>&1 &

for _ in $(seq 1 30); do
  if ss -tln | grep -Eq '127\.0\.0\.1:9000[[:space:]]'; then
    exit 0
  fi
  sleep 0.1
done

echo "Upstream backend failed to bind 127.0.0.1:9000" >&2
exit 1
