#!/usr/bin/env bash
set -euo pipefail

nohup /usr/local/bin/log-writer.sh --leak </dev/null >/dev/null 2>&1 &

for _ in $(seq 1 50); do
  if [ -f /run/log-writer.ready ]; then
    exit 0
  fi
  sleep 0.1
done

echo "log-writer.sh did not finish initializing deleted open file" >&2
exit 1
