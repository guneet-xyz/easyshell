#!/bin/sh
set -u

score=0
max_score=100
CRON_FILE="/etc/cron.d/report-sync"
SCRIPT="/usr/local/bin/report-sync.sh"
OUT_DIR="/var/spool/reports"
OUT_FILE="/var/spool/reports/latest.txt"

# Check 1 (25 pts): /etc/cron.d/report-sync valid ownership, mode 0644, LF endings, newline, includes reportbot user
c1_pass=false
c1_msg="/etc/cron.d/report-sync does not exist."
if [ -f "$CRON_FILE" ]; then
  _owner=$(stat -c '%U:%G' "$CRON_FILE" 2>/dev/null || true)
  _mode=$(stat -c '%a' "$CRON_FILE" 2>/dev/null || true)
  _has_cr=$(tr -cd '\r' < "$CRON_FILE" | wc -c | tr -d ' ')
  _last_nl=$(tail -c 1 "$CRON_FILE" 2>/dev/null | wc -l | tr -d ' ')
  if [ "$_owner" != "root:root" ] || [ "$_mode" != "644" ]; then
    c1_msg="/etc/cron.d/report-sync must be owned root:root with mode 0644."
  elif [ "$_has_cr" != "0" ]; then
    c1_msg="/etc/cron.d/report-sync contains CRLF carriage returns."
  elif [ "$_last_nl" != "1" ]; then
    c1_msg="/etc/cron.d/report-sync must end with a trailing newline."
  elif grep -Eq '^[[:space:]]*\*/10[[:space:]]+\*[[:space:]]+\*[[:space:]]+\*[[:space:]]+\*[[:space:]]+reportbot[[:space:]]+/usr/local/bin/report-sync\.sh([[:space:]]|$)' "$CRON_FILE"; then
    c1_pass=true
    c1_msg="/etc/cron.d/report-sync is properly formatted (0644 root:root) and schedules reportbot."
    score=$((score + 25))
  else
    c1_msg="/etc/cron.d/report-sync must contain '*/10 * * * * reportbot /usr/local/bin/report-sync.sh'."
  fi
fi

# Check 2 (25 pts): /usr/local/bin/report-sync.sh is executable by reportbot, LF only, valid bash syntax
c2_pass=false
c2_msg="/usr/local/bin/report-sync.sh does not exist."
if [ -f "$SCRIPT" ]; then
  _cr=$(tr -cd '\r' < "$SCRIPT" | wc -c | tr -d ' ')
  if [ "$_cr" != "0" ]; then
    c2_msg="/usr/local/bin/report-sync.sh still contains Windows CRLF line endings."
  elif ! su -s /bin/sh reportbot -c 'test -x /usr/local/bin/report-sync.sh' >/dev/null 2>&1; then
    c2_msg="/usr/local/bin/report-sync.sh is not executable by reportbot."
  elif ! bash -n "$SCRIPT" >/dev/null 2>&1; then
    c2_msg="/usr/local/bin/report-sync.sh has Bash syntax errors."
  else
    c2_pass=true
    c2_msg="/usr/local/bin/report-sync.sh has LF line endings, executable permissions, and valid syntax."
    score=$((score + 25))
  fi
fi

# Check 3 (25 pts): /var/spool/reports owned/writable by reportbot and latest.txt generated as reportbot
c3_pass=false
c3_msg="Output directory /var/spool/reports is missing."
if [ -d "$OUT_DIR" ]; then
  _dir_user=$(stat -c '%U' "$OUT_DIR" 2>/dev/null || true)
  if [ "$_dir_user" != "reportbot" ] || ! su -s /bin/sh reportbot -c 'test -w /var/spool/reports' >/dev/null 2>&1; then
    c3_msg="/var/spool/reports must be owned and writable by reportbot (found owner '${_dir_user}')."
  elif [ ! -f "$OUT_FILE" ]; then
    c3_msg="/var/spool/reports/latest.txt has not been generated yet (run the script as reportbot)."
  else
    _file_user=$(stat -c '%U' "$OUT_FILE" 2>/dev/null || true)
    if [ "$_file_user" != "reportbot" ]; then
      c3_msg="/var/spool/reports/latest.txt must be owned by reportbot (found '${_file_user}')."
    elif grep -Eq '^REPORT_STATUS=synced$' "$OUT_FILE"; then
      c3_pass=true
      c3_msg="/var/spool/reports and latest.txt are owned by reportbot with expected synced output."
      score=$((score + 25))
    else
      c3_msg="/var/spool/reports/latest.txt does not contain REPORT_STATUS=synced."
    fi
  fi
fi

# Check 4 (25 pts): script succeeds cleanly under cron's minimal environment as reportbot
c4_pass=false
c4_msg="Executing /usr/local/bin/report-sync.sh as reportbot under cron environment failed."
if [ "$c2_pass" = "true" ] && [ -d "$OUT_DIR" ]; then
  _cron_path="/usr/bin:/bin"
  if [ -f "$CRON_FILE" ]; then
    _cfg_path=$(awk -F= '/^[[:space:]]*PATH=/ {sub(/^[[:space:]]*PATH=/, ""); gsub(/^["'\'']|["'\'']$/, ""); print; exit}' "$CRON_FILE" 2>/dev/null || true)
    if [ -n "$_cfg_path" ]; then
      _cron_path="$_cfg_path"
    fi
  fi
  rm -f "$OUT_FILE"
  if su -s /bin/sh reportbot -c "env -i HOME=/home/reportbot USER=reportbot PATH='${_cron_path}' /usr/local/bin/report-sync.sh" >/dev/null 2>&1; then
    if [ -f "$OUT_FILE" ] && grep -Eq '^REPORT_STATUS=synced$' "$OUT_FILE" && grep -Eq '^GENERATED_BY=reportbot$' "$OUT_FILE"; then
      c4_pass=true
      c4_msg="/usr/local/bin/report-sync.sh runs cleanly as reportbot under cron's environment and regenerates latest.txt."
      score=$((score + 25))
    else
      c4_msg="Script exited 0 under cron environment, but latest.txt did not contain expected fmt-report output."
    fi
  else
    c4_msg="Script failed under cron's minimal PATH (${_cron_path}); ensure /opt/reporting/bin is in PATH and permissions are fixed."
  fi
fi

overall=false
if [ "$score" -eq "$max_score" ]; then
  overall=true
fi

printf '{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"/etc/cron.d/report-sync syntax and user","passed":%s,"weight":25,"message":"%s"},{"name":"report-sync.sh LF endings and executable","passed":%s,"weight":25,"message":"%s"},{"name":"/var/spool/reports ownership and latest.txt","passed":%s,"weight":25,"message":"%s"},{"name":"Script executes cleanly under cron PATH","passed":%s,"weight":25,"message":"%s"}]}\n' \
  "$overall" "$score" "$max_score" \
  "$c1_pass" "$c1_msg" \
  "$c2_pass" "$c2_msg" \
  "$c3_pass" "$c3_msg" \
  "$c4_pass" "$c4_msg"

if [ "$overall" = "true" ]; then
  exit 0
fi
exit 1
