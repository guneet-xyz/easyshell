#!/bin/sh
set -u

score=0
max_score=100

# Check 1 (25 pts): runaway-worker is not running and exited gracefully via SIGTERM
c1_pass=false
c1_msg="Process /usr/local/bin/runaway-worker is still running."
_runaway_pids=$(pgrep -f '/usr/local/bin/runaway-worker' 2>/dev/null || true)
if [ -z "$_runaway_pids" ]; then
  if [ -f /run/ops/runaway-worker.status ] && [ "$(cat /run/ops/runaway-worker.status 2>/dev/null || true)" = "stopped-via-sigterm" ]; then
    c1_pass=true
    c1_msg="runaway-worker was gracefully terminated via SIGTERM."
    score=$((score + 25))
  else
    c1_msg="runaway-worker is stopped, but its SIGTERM shutdown handler did not run (avoid SIGKILL / kill -9)."
  fi
fi

# Check 2 (25 pts): batch-worker is still running cleanly
c2_pass=false
c2_msg="Process /usr/local/bin/batch-worker is not running."
_batch_pids=$(pgrep -f '/usr/local/bin/batch-worker' 2>/dev/null || true)
_batch_count=$(printf '%s\n' "$_batch_pids" | sed '/^$/d' | wc -l | tr -d ' ')
_batch_pid=""
if [ "$_batch_count" -eq 1 ]; then
  _batch_pid=$(printf '%s\n' "$_batch_pids" | sed '/^$/d' | head -n 1)
  c2_pass=true
  c2_msg="batch-worker is running cleanly."
  score=$((score + 25))
elif [ "$_batch_count" -gt 1 ]; then
  c2_msg="Multiple batch-worker processes are running; expected a single running instance."
fi

# Check 3 (25 pts): batch-worker has nice value 10
c3_pass=false
c3_msg="Cannot check nice value because batch-worker is not running."
if [ -n "$_batch_pid" ]; then
  _ni=$(ps -o ni= -p "$_batch_pid" 2>/dev/null | tr -d ' ' || true)
  if [ "$_ni" = "10" ]; then
    c3_pass=true
    c3_msg="batch-worker is running with nice value 10."
    score=$((score + 25))
  else
    c3_msg="batch-worker nice value is ${_ni:-unknown}, expected 10."
  fi
fi

# Check 4 (25 pts): /srv/ops/process-report.txt records live batch-worker PID and NICE=10
c4_pass=false
c4_msg="File /srv/ops/process-report.txt does not exist."
if [ -f /srv/ops/process-report.txt ]; then
  _rep_pid=$(awk -F= '/^PID=/ {print $2; exit}' /srv/ops/process-report.txt 2>/dev/null | tr -d ' \r')
  _rep_nice=$(awk -F= '/^NICE=/ {print $2; exit}' /srv/ops/process-report.txt 2>/dev/null | tr -d ' \r')
  if [ -n "$_batch_pid" ] && [ "$_rep_pid" = "$_batch_pid" ] && [ "$_rep_nice" = "10" ]; then
    c4_pass=true
    c4_msg="/srv/ops/process-report.txt accurately records batch-worker PID and NICE=10."
    score=$((score + 25))
  else
    c4_msg="/srv/ops/process-report.txt must contain PID=<running batch-worker PID> and NICE=10."
  fi
fi

overall=false
if [ "$score" -eq "$max_score" ]; then
  overall=true
fi

printf '{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"runaway-worker terminated via SIGTERM","passed":%s,"weight":25,"message":"%s"},{"name":"batch-worker remains running","passed":%s,"weight":25,"message":"%s"},{"name":"batch-worker reniced to 10","passed":%s,"weight":25,"message":"%s"},{"name":"Process report matches live state","passed":%s,"weight":25,"message":"%s"}]}\n' \
  "$overall" "$score" "$max_score" \
  "$c1_pass" "$c1_msg" \
  "$c2_pass" "$c2_msg" \
  "$c3_pass" "$c3_msg" \
  "$c4_pass" "$c4_msg"

if [ "$overall" = "true" ]; then
  exit 0
fi
exit 1
