#!/usr/bin/env bash
set -euo pipefail

nohup python3 /opt/rogue/placeholder-listener.py </dev/null >/dev/null 2>&1 &

for _ in $(seq 1 30); do
  if ss -tln | grep -Eq '127\.0\.0\.1:8085[[:space:]]'; then
    exit 0
  fi
  sleep 0.1
done

echo "Rogue listener failed to bind 127.0.0.1:8085" >&2
exit 1
