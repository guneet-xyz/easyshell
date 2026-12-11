#!/bin/sh
set -u

score=0
max_score=100

QUEUE_DIR="/var/spool/mailqueue"
REPORT_FILE="/srv/storage/inode-report.txt"

# Check 1 (25 pts): Zero *.tmp files remain anywhere under /var/spool/mailqueue
c1_pass=false
c1_msg="Directory /var/spool/mailqueue does not exist."
if [ -d "$QUEUE_DIR" ]; then
  tmp_count=$(find "$QUEUE_DIR" -type f -name '*.tmp' 2>/dev/null | wc -l | tr -d ' ')
  if [ "$tmp_count" = "0" ]; then
    c1_pass=true
    c1_msg="All stale *.tmp files were removed from /var/spool/mailqueue and its subdirectories."
    score=$((score + 25))
  else
    c1_msg="Found ${tmp_count} remaining *.tmp files under /var/spool/mailqueue."
  fi
fi

# Check 2 (30 pts): All 12 critical *.msg files and subdirectories are preserved intact
c2_pass=false
c2_msg="Directory /var/spool/mailqueue does not exist."
if [ -d "$QUEUE_DIR" ]; then
  msg_ok=true
  msg_err=""

  for sub in incoming retry archive; do
    if [ ! -d "${QUEUE_DIR}/${sub}" ]; then
      msg_ok=false
      msg_err="Subdirectory ${QUEUE_DIR}/${sub} is missing."
      break
    fi
  done

  if [ "$msg_ok" = "true" ]; then
    for spec in \
      "root-01.msg:msg-id=001" \
      "root-02.msg:msg-id=002" \
      "root-03.msg:msg-id=003" \
      "root-04.msg:msg-id=004" \
      "incoming/inc-05.msg:msg-id=005" \
      "incoming/inc-06.msg:msg-id=006" \
      "incoming/inc-07.msg:msg-id=007" \
      "incoming/inc-08.msg:msg-id=008" \
      "retry/ret-09.msg:msg-id=009" \
      "retry/ret-10.msg:msg-id=010" \
      "archive/arc-11.msg:msg-id=011" \
      "archive/arc-12.msg:msg-id=012"; do
      rel="${spec%%:*}"
      expected="${spec#*:}"
      full="${QUEUE_DIR}/${rel}"
      if [ ! -f "$full" ]; then
        msg_ok=false
        msg_err="Critical message file ${full} is missing."
        break
      fi
      if ! grep -Fq "$expected" "$full" 2>/dev/null; then
        msg_ok=false
        msg_err="Critical message file ${full} was modified."
        break
      fi
    done
  fi

  if [ "$msg_ok" = "true" ]; then
    c2_pass=true
    c2_msg="All 12 critical *.msg files and queue subdirectories are intact."
    score=$((score + 30))
  else
    c2_msg="$msg_err"
  fi
fi

# Check 3 (20 pts): Exactly 12 regular files remain under /var/spool/mailqueue
c3_pass=false
c3_msg="Directory /var/spool/mailqueue does not exist."
if [ -d "$QUEUE_DIR" ]; then
  total_files=$(find "$QUEUE_DIR" -type f 2>/dev/null | wc -l | tr -d ' ')
  if [ "$total_files" = "12" ]; then
    c3_pass=true
    c3_msg="Exactly 12 regular files remain under /var/spool/mailqueue."
    score=$((score + 20))
  else
    c3_msg="Expected 12 regular files under /var/spool/mailqueue, found ${total_files}."
  fi
fi

# Check 4 (25 pts): /srv/storage/inode-report.txt accurately records directory and remaining count
c4_pass=false
c4_msg="Report file /srv/storage/inode-report.txt does not exist."
if [ -f "$REPORT_FILE" ]; then
  dir_val=$(grep -E '^DIRECTORY=' "$REPORT_FILE" 2>/dev/null | tail -n 1 | cut -d= -f2- | tr -d ' \r' || true)
  cnt_val=$(grep -E '^REMAINING_FILES=' "$REPORT_FILE" 2>/dev/null | tail -n 1 | cut -d= -f2- | tr -d ' \r' || true)
  dir_val="${dir_val%/}"
  if [ "$dir_val" = "/var/spool/mailqueue" ] && [ "$cnt_val" = "12" ]; then
    c4_pass=true
    c4_msg="/srv/storage/inode-report.txt records DIRECTORY=/var/spool/mailqueue and REMAINING_FILES=12."
    score=$((score + 25))
  else
    c4_msg="/srv/storage/inode-report.txt must contain DIRECTORY=/var/spool/mailqueue and REMAINING_FILES=12."
  fi
fi

overall=false
if [ "$score" -eq "$max_score" ]; then
  overall=true
fi

printf '{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"All stale *.tmp files deleted","passed":%s,"weight":25,"message":"%s"},{"name":"Critical *.msg files and subdirectories preserved","passed":%s,"weight":30,"message":"%s"},{"name":"Remaining file count is exactly 12","passed":%s,"weight":20,"message":"%s"},{"name":"Cleanup report recorded in /srv/storage/inode-report.txt","passed":%s,"weight":25,"message":"%s"}]}\n' \
  "$overall" "$score" "$max_score" \
  "$c1_pass" "$c1_msg" \
  "$c2_pass" "$c2_msg" \
  "$c3_pass" "$c3_msg" \
  "$c4_pass" "$c4_msg"

if [ "$overall" = "true" ]; then
  exit 0
fi
exit 1
