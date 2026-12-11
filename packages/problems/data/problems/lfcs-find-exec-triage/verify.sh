#!/bin/sh
set -u

score=0
max_score=100

check_sorted_report() {
  _file="$1"
  _expected="$2"
  if [ ! -f "$_file" ]; then
    return 1
  fi
  _actual=$(sed '/^[[:space:]]*$/d' "$_file" 2>/dev/null || true)
  [ "$_actual" = "$_expected" ]
}

# Check 1 (25 pts): /srv/reports/suid.txt
exp_suid=$(printf '/srv/audit/bin/helper-suid\n/srv/audit/misc/diag-suid')
c1_pass=false
c1_msg="Report /srv/reports/suid.txt does not match the sorted SUID files under /srv/audit."
if check_sorted_report /srv/reports/suid.txt "$exp_suid"; then
  c1_pass=true
  c1_msg="/srv/reports/suid.txt lists all SUID files in sorted order."
  score=$((score + 25))
fi

# Check 2 (25 pts): /srv/reports/large.txt
exp_large=$(printf '/srv/audit/data/dump-big.bin\n/srv/audit/misc/archive-big.dat')
c2_pass=false
c2_msg="Report /srv/reports/large.txt does not match the sorted files larger than 2 MiB under /srv/audit."
if check_sorted_report /srv/reports/large.txt "$exp_large"; then
  c2_pass=true
  c2_msg="/srv/reports/large.txt lists all files larger than 2 MiB in sorted order."
  score=$((score + 25))
fi

# Check 3 (25 pts): /srv/reports/legacy.txt
exp_legacy=$(printf '/srv/audit/legacy/old-job.sh\n/srv/audit/misc/orphan-note.txt')
c3_pass=false
c3_msg="Report /srv/reports/legacy.txt does not match the sorted files owned by legacy under /srv/audit."
if check_sorted_report /srv/reports/legacy.txt "$exp_legacy"; then
  c3_pass=true
  c3_msg="/srv/reports/legacy.txt lists all files owned by user legacy in sorted order."
  score=$((score + 25))
fi

# Check 4 (25 pts): Old .log files deleted, recent .log files and README.txt kept
c4_pass=false
c4_msg="Expired log cleanup under /srv/audit/logs/ is incomplete."
if [ -e /srv/audit/logs/app-2025.log ] || [ -e /srv/audit/logs/worker-old.log ]; then
  c4_msg="One or more .log files older than 30 days still exist under /srv/audit/logs/."
elif [ ! -f /srv/audit/logs/app-current.log ] || [ ! -f /srv/audit/logs/worker-recent.log ]; then
  c4_msg="Recent .log files under /srv/audit/logs/ were accidentally deleted."
elif [ ! -f /srv/audit/logs/README.txt ]; then
  c4_msg="Non-log file /srv/audit/logs/README.txt was accidentally deleted."
else
  c4_pass=true
  c4_msg="Expired .log files (>30 days) were removed while recent logs and README.txt remain intact."
  score=$((score + 25))
fi

overall=false
if [ "$score" -eq "$max_score" ]; then
  overall=true
fi

printf '{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"Sorted SUID report in /srv/reports/suid.txt","passed":%s,"weight":25,"message":"%s"},{"name":"Sorted >2 MiB report in /srv/reports/large.txt","passed":%s,"weight":25,"message":"%s"},{"name":"Sorted legacy-owned report in /srv/reports/legacy.txt","passed":%s,"weight":25,"message":"%s"},{"name":"Expired .log files removed safely under /srv/audit/logs","passed":%s,"weight":25,"message":"%s"}]}\n' \
  "$overall" "$score" "$max_score" \
  "$c1_pass" "$c1_msg" \
  "$c2_pass" "$c2_msg" \
  "$c3_pass" "$c3_msg" \
  "$c4_pass" "$c4_msg"

if [ "$overall" = "true" ]; then
  exit 0
fi
exit 1
