#!/bin/sh
set -u

score=0
max_score=100

PAYMENTS_ORIG_PID_FILE="/var/lib/sre-daemons/payments.initial.pid"

# Check 1 (30 pts): No deleted events.log FD > 1 MiB remains open
c1_pass=true
c1_msg="No deleted events.log file descriptor larger than 1 MiB remains open."
leaked_desc=""
for fdpath in /proc/[0-9]*/fd/*; do
  [ -e "$fdpath" ] || [ -L "$fdpath" ] || continue
  target=$(readlink "$fdpath" 2>/dev/null || true)
  case "$target" in
    *"events.log"*"(deleted)"*)
      fsize=$(stat -L -c '%s' "$fdpath" 2>/dev/null || echo 0)
      if [ "$fsize" -gt 1048576 ] 2>/dev/null; then
        c1_pass=false
        leaked_desc="${fdpath} (${fsize} bytes)"
        break
      fi
      ;;
  esac
done
if [ "$c1_pass" = "true" ]; then
  score=$((score + 30))
else
  c1_msg="Deleted events.log FD is still held open at ${leaked_desc}."
fi

# Check 2 (25 pts): ingest-daemon is running and holds an active non-deleted FD to /var/log/ingest/events.log
c2_pass=false
c2_msg="ingest-daemon is not running with a live open FD to /var/log/ingest/events.log."
ingest_pids=$(pgrep -f '/usr/local/bin/ingest-daemon' 2>/dev/null || true)
if [ -n "$ingest_pids" ]; then
  for ipid in $ingest_pids; do
    for fdpath in /proc/"$ipid"/fd/*; do
      [ -L "$fdpath" ] || continue
      target=$(readlink "$fdpath" 2>/dev/null || true)
      if [ "$target" = "/var/log/ingest/events.log" ]; then
        c2_pass=true
        c2_msg="ingest-daemon (PID ${ipid}) is running and writing to live /var/log/ingest/events.log."
        score=$((score + 25))
        break 2
      fi
    done
  done
  if [ "$c2_pass" = "false" ]; then
    c2_msg="ingest-daemon is running, but has not reopened /var/log/ingest/events.log."
  fi
fi

# Check 3 (20 pts): /var/log/ingest/events.log exists, is non-empty, and is <= 1 MiB
c3_pass=false
c3_msg="/var/log/ingest/events.log does not exist as a healthy reopened log file."
if [ -f /var/log/ingest/events.log ]; then
  disk_sz=$(stat -c '%s' /var/log/ingest/events.log 2>/dev/null || echo 0)
  if [ "$disk_sz" -gt 0 ] 2>/dev/null && [ "$disk_sz" -le 1048576 ] 2>/dev/null; then
    c3_pass=true
    c3_msg="/var/log/ingest/events.log is present, non-empty (${disk_sz} bytes), and <= 1 MiB."
    score=$((score + 20))
  else
    c3_msg="/var/log/ingest/events.log size (${disk_sz} bytes) must be > 0 and <= 1 MiB."
  fi
fi

# Check 4 (25 pts): Sibling healthy payments-worker daemon is still alive with its exact original PID
c4_pass=false
c4_msg="Sibling healthy daemon payments-worker was killed or restarted."
orig_pay_pid=$(tr -dc '0-9' < "$PAYMENTS_ORIG_PID_FILE" 2>/dev/null || true)
if [ -n "$orig_pay_pid" ] && kill -0 "$orig_pay_pid" 2>/dev/null; then
  cmdline=$(tr '\0' ' ' < "/proc/${orig_pay_pid}/cmdline" 2>/dev/null || true)
  case "$cmdline" in
    *"/usr/local/bin/payments-worker"*)
      c4_pass=true
      c4_msg="Sibling payments-worker remained undisturbed at original PID ${orig_pay_pid}."
      score=$((score + 25))
      ;;
  esac
fi

overall=false
if [ "$score" -eq "$max_score" ]; then
  overall=true
fi

printf '{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"Leaked deleted events.log FD reclaimed","passed":%s,"weight":30,"message":"%s"},{"name":"ingest-daemon running with live events.log FD","passed":%s,"weight":25,"message":"%s"},{"name":"Fresh /var/log/ingest/events.log exists (<= 1 MiB)","passed":%s,"weight":20,"message":"%s"},{"name":"Healthy sibling payments-worker untouched","passed":%s,"weight":25,"message":"%s"}]}\n' \
  "$overall" "$score" "$max_score" \
  "$c1_pass" "$c1_msg" \
  "$c2_pass" "$c2_msg" \
  "$c3_pass" "$c3_msg" \
  "$c4_pass" "$c4_msg"

if [ "$overall" = "true" ]; then
  exit 0
fi
exit 1
