#!/usr/bin/env bash
set -euo pipefail

# Work around container runtimes setting RLIMIT_NOFILE=1073741816, which causes
# lsof to hang iterating over a billion FDs on startup.
if [ -x /usr/bin/lsof ] && [ ! -x /usr/bin/lsof.real ]; then
  mv /usr/bin/lsof /usr/bin/lsof.real
  cat <<'WRAP' > /usr/bin/lsof
#!/bin/sh
cur_nofile=$(ulimit -n 2>/dev/null || echo 1024)
if [ "$cur_nofile" = "unlimited" ] || [ "$cur_nofile" -gt 65536 ] 2>/dev/null; then
  ulimit -n 4096 2>/dev/null || true
fi
exec /usr/bin/lsof.real "$@"
WRAP
  chmod 0755 /usr/bin/lsof
fi

rm -rf /var/log/legacy /srv/storage /var/lib/log-writer
mkdir -p /var/log/legacy /srv/storage /var/lib/log-writer

cat <<'EOF' > /usr/local/bin/log-writer.sh
#!/usr/bin/env bash
set -euo pipefail

mode="${1:---clean}"
mkdir -p /var/log/legacy /var/lib/log-writer

if [ "$mode" = "--leak" ]; then
  rm -f /run/log-writer.ready
  exec 3>/var/log/legacy/ghost.log
  dd if=/dev/zero bs=1M count=12 status=none >&3
  rm -f /var/log/legacy/ghost.log
  echo "$$" > /run/log-writer.pid
  echo "$$" > /var/lib/log-writer/initial.pid
  touch /run/log-writer.ready
  while true; do
    sleep 60 3>&-
  done
else
  echo "$$" > /run/log-writer.pid
  echo "$(date -u +%FT%TZ) log-writer started cleanly" >> /var/log/legacy/app.log
  while true; do
    sleep 60
  done
fi
EOF
chmod 0755 /usr/local/bin/log-writer.sh

cat <<'EOF' > /usr/local/bin/restart-log-writer.sh
#!/usr/bin/env bash
set -euo pipefail

pids=$(pgrep -f '/usr/local/bin/log-writer\.sh' || true)
if [ -n "$pids" ]; then
  kill $pids 2>/dev/null || true
  for _ in $(seq 1 30); do
    if ! pgrep -f '/usr/local/bin/log-writer\.sh' >/dev/null 2>&1; then
      break
    fi
    sleep 0.1
  done
  remaining=$(pgrep -f '/usr/local/bin/log-writer\.sh' || true)
  if [ -n "$remaining" ]; then
    kill -9 $remaining 2>/dev/null || true
    sleep 0.1
  fi
fi

rm -f /run/log-writer.pid
nohup /usr/local/bin/log-writer.sh --clean </dev/null >/dev/null 2>&1 &

for _ in $(seq 1 30); do
  if [ -s /run/log-writer.pid ] && pgrep -f '/usr/local/bin/log-writer\.sh' >/dev/null 2>&1; then
    exit 0
  fi
  sleep 0.1
done

echo "Failed to restart log-writer.sh" >&2
exit 1
EOF
chmod 0755 /usr/local/bin/restart-log-writer.sh
