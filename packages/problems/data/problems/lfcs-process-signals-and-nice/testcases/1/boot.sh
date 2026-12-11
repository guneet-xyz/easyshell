#!/usr/bin/env bash
set -euo pipefail

mkdir -p /run/ops
rm -f /run/ops/runaway-worker.status /run/ops/runaway-worker.ready /run/ops/batch-worker.ready

nohup /usr/local/bin/runaway-worker </dev/null >/dev/null 2>&1 &
nohup /usr/local/bin/batch-worker </dev/null >/dev/null 2>&1 &

for _ in $(seq 1 40); do
  if [ -f /run/ops/runaway-worker.ready ] && [ -f /run/ops/batch-worker.ready ]; then
    break
  fi
  sleep 0.05
done

rm -f /run/ops/runaway-worker.ready /run/ops/batch-worker.ready
