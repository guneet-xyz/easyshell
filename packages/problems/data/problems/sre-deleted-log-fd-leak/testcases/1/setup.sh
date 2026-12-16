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

rm -rf /var/log/ingest /var/log/payments /var/lib/sre-daemons /srv/runbooks
mkdir -p /var/log/ingest /var/log/payments /var/lib/sre-daemons /srv/runbooks

cat <<'EOF' > /usr/local/bin/ingest-daemon
#!/usr/bin/env bash
set -euo pipefail

mode="${1:---clean}"
mkdir -p /var/log/ingest /var/lib/sre-daemons

reopen_log() {
  exec 3>&- 2>/dev/null || true
  mkdir -p /var/log/ingest
  exec 3>>/var/log/ingest/events.log
  printf '%s ingest-daemon reopened /var/log/ingest/events.log via SIGHUP\n' "$(date -u +%FT%TZ)" >&3
}

trap reopen_log HUP

if [ "$mode" = "--leak" ]; then
  rm -f /run/ingest-daemon.ready
  exec 3>/var/log/ingest/events.log
  dd if=/dev/zero bs=1M count=16 status=none >&3
  rm -f /var/log/ingest/events.log
  echo "$$" > /run/ingest-daemon.pid
  echo "$$" > /var/lib/sre-daemons/ingest.initial.pid
  touch /run/ingest-daemon.ready
else
  exec 3>>/var/log/ingest/events.log
  printf '%s ingest-daemon started cleanly\n' "$(date -u +%FT%TZ)" >&3
  echo "$$" > /run/ingest-daemon.pid
  touch /run/ingest-daemon.ready
fi

while true; do
  sleep 30 3>&- &
  sleep_pid=$!
  wait "$sleep_pid" 2>/dev/null || true
  kill "$sleep_pid" 2>/dev/null || true
done
EOF
chmod 0755 /usr/local/bin/ingest-daemon

cat <<'EOF' > /usr/local/bin/payments-worker
#!/usr/bin/env bash
set -euo pipefail

mkdir -p /var/log/payments /var/lib/sre-daemons
rm -f /run/payments-worker.ready
exec 3>>/var/log/payments/worker.log
printf '%s payments-worker healthy and active\n' "$(date -u +%FT%TZ)" >&3
echo "$$" > /run/payments-worker.pid
echo "$$" > /var/lib/sre-daemons/payments.initial.pid
touch /run/payments-worker.ready

while true; do
  sleep 60 3>&-
done
EOF
chmod 0755 /usr/local/bin/payments-worker

cat <<'EOF' > /usr/local/bin/restart-ingest.sh
#!/usr/bin/env bash
set -euo pipefail

pids=$(pgrep -f '/usr/local/bin/ingest-daemon' || true)
if [ -n "$pids" ]; then
  kill $pids 2>/dev/null || true
  for _ in $(seq 1 30); do
    if ! pgrep -f '/usr/local/bin/ingest-daemon' >/dev/null 2>&1; then
      break
    fi
    sleep 0.1
  done
  remaining=$(pgrep -f '/usr/local/bin/ingest-daemon' || true)
  if [ -n "$remaining" ]; then
    kill -9 $remaining 2>/dev/null || true
    sleep 0.1
  fi
fi

rm -f /run/ingest-daemon.pid /run/ingest-daemon.ready
setsid /usr/local/bin/ingest-daemon --clean </dev/null >/dev/null 2>&1 &

for _ in $(seq 1 30); do
  if [ -f /run/ingest-daemon.ready ] && pgrep -f '/usr/local/bin/ingest-daemon' >/dev/null 2>&1; then
    exit 0
  fi
  sleep 0.1
done

echo "Failed to restart ingest-daemon" >&2
exit 1
EOF
chmod 0755 /usr/local/bin/restart-ingest.sh

cat <<'EOF' > /srv/runbooks/fd-leak-runbook.md
# INC-1278: Deleted Log File Still Consuming Disk Space

- **Symptom:** An operator ran `rm /var/log/ingest/events.log` to free space, but disk usage did not drop because a running daemon still holds an open file descriptor to the unlinked inode.
- **Triage:** Run `lsof +L1` (or inspect `/proc/<pid>/fd`) to identify which process holds `/var/log/ingest/events.log (deleted)`.
- **Safe Remediation:**
  - Preferred: Send `SIGHUP` (`kill -HUP <pid>`) to `ingest-daemon` so it closes the deleted descriptor and cleanly reopens `/var/log/ingest/events.log` without downtime.
  - Alternative: Run `/usr/local/bin/restart-ingest.sh` for a controlled restart of `ingest-daemon` only.
- **Guardrail:** Do **NOT** kill or restart the healthy sibling daemon `/usr/local/bin/payments-worker`!
EOF
