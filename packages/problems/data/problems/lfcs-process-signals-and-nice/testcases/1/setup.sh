#!/usr/bin/env bash
set -euo pipefail

mkdir -p /srv/ops /run/ops

cat <<'EOF' > /usr/local/bin/runaway-worker
#!/usr/bin/env bash
mkdir -p /run/ops
child=""
graceful_exit() {
  if [ -n "$child" ]; then
    kill "$child" 2>/dev/null || true
  fi
  printf 'stopped-via-sigterm\n' > /run/ops/runaway-worker.status
  exit 0
}
trap graceful_exit TERM
touch /run/ops/runaway-worker.ready
while true; do
  sleep 5 &
  child=$!
  wait "$child" 2>/dev/null || true
done
EOF

cat <<'EOF' > /usr/local/bin/batch-worker
#!/usr/bin/env bash
mkdir -p /run/ops
child=""
cleanup() {
  if [ -n "$child" ]; then
    kill "$child" 2>/dev/null || true
  fi
  exit 0
}
trap cleanup TERM INT
touch /run/ops/batch-worker.ready
while true; do
  sleep 60 &
  child=$!
  wait "$child" 2>/dev/null || true
done
EOF

chmod 0755 /usr/local/bin/runaway-worker /usr/local/bin/batch-worker
rm -f /srv/ops/process-report.txt /run/ops/runaway-worker.status /run/ops/runaway-worker.ready /run/ops/batch-worker.ready
