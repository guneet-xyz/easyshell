#!/bin/sh
set -u

score=0
max_score=100

ORIG_PID_FILE="/var/lib/log-writer/initial.pid"
REPORT_FILE="/srv/storage/reclaimed.txt"

# Check 1 (30 pts): No deleted ghost.log FD > 1 MiB remains open
c1_pass=true
c1_msg="No deleted ghost.log file descriptor larger than 1 MiB remains open."
leaked_desc=""
for fdpath in /proc/[0-9]*/fd/*; do
  [ -e "$fdpath" ] || [ -L "$fdpath" ] || continue
  target=$(readlink "$fdpath" 2>/dev/null || true)
  case "$target" in
    *"ghost.log"*"(deleted)"*)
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
  c1_msg="Leaked deleted ghost.log FD is still open at ${leaked_desc}."
fi

# Check 2 (25 pts): log-writer.sh service is running cleanly
c2_pass=false
c2_msg="Worker /usr/local/bin/log-writer.sh is not running (truncate FD or use /usr/local/bin/restart-log-writer.sh)."
if pgrep -f '/usr/local/bin/log-writer\.sh' >/dev/null 2>&1; then
  c2_pass=true
  c2_msg="Worker /usr/local/bin/log-writer.sh is running."
  score=$((score + 25))
fi

# Check 3 (30 pts): /srv/storage/reclaimed.txt contains the exact original PID
c3_pass=false
c3_msg="File /srv/storage/reclaimed.txt does not exist."
orig_pid=$(tr -dc '0-9' < "$ORIG_PID_FILE" 2>/dev/null || true)
if [ -f "$REPORT_FILE" ]; then
  recorded_pid=$(head -n 1 "$REPORT_FILE" 2>/dev/null | tr -d ' \t\r\n' || true)
  if [ -n "$orig_pid" ] && [ "$recorded_pid" = "$orig_pid" ]; then
    c3_pass=true
    c3_msg="/srv/storage/reclaimed.txt matches the original leaking PID (${orig_pid})."
    score=$((score + 30))
  else
    c3_msg="Expected original PID ${orig_pid} in /srv/storage/reclaimed.txt, got '${recorded_pid}'."
  fi
fi

# Check 4 (15 pts): /var/log/legacy/ghost.log is not left behind as a large file on disk
c4_pass=false
c4_msg="File /var/log/legacy/ghost.log still occupies more than 1 MiB on disk."
if [ ! -e /var/log/legacy/ghost.log ]; then
  c4_pass=true
  c4_msg="No large leftover /var/log/legacy/ghost.log file exists on disk."
  score=$((score + 15))
else
  disk_sz=$(stat -c '%s' /var/log/legacy/ghost.log 2>/dev/null || echo 0)
  if [ "$disk_sz" -le 1048576 ] 2>/dev/null; then
    c4_pass=true
    c4_msg="/var/log/legacy/ghost.log is <= 1 MiB on disk."
    score=$((score + 15))
  fi
fi

overall=false
if [ "$score" -eq "$max_score" ]; then
  overall=true
fi

printf '{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"Leaked deleted ghost.log FD reclaimed","passed":%s,"weight":30,"message":"%s"},{"name":"log-writer.sh service is running","passed":%s,"weight":25,"message":"%s"},{"name":"Original PID recorded in /srv/storage/reclaimed.txt","passed":%s,"weight":30,"message":"%s"},{"name":"No large leftover ghost.log on disk","passed":%s,"weight":15,"message":"%s"}]}\n' \
  "$overall" "$score" "$max_score" \
  "$c1_pass" "$c1_msg" \
  "$c2_pass" "$c2_msg" \
  "$c3_pass" "$c3_msg" \
  "$c4_pass" "$c4_msg"

if [ "$overall" = "true" ]; then
  exit 0
fi
exit 1
