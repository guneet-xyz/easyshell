#!/usr/bin/env bash
set -euo pipefail

setsid /usr/local/bin/payments-worker </dev/null >/dev/null 2>&1 &
setsid /usr/local/bin/ingest-daemon --leak </dev/null >/dev/null 2>&1 &

for _ in $(seq 1 50); do
  if [ -f /run/payments-worker.ready ] && [ -f /run/ingest-daemon.ready ]; then
    exit 0
  fi
  sleep 0.1
done

echo "SRE daemons failed to initialize" >&2
exit 1
