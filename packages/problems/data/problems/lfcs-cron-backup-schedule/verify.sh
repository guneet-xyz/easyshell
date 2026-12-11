#!/bin/sh
set -u

score=0
max_score=100

# Check 1 (25 pts): /usr/local/bin/run-backup.sh is executable by backupops
c1_pass=false
c1_msg="/usr/local/bin/run-backup.sh is not executable by backupops."
if [ -f /usr/local/bin/run-backup.sh ] && su -s /bin/sh backupops -c 'test -x /usr/local/bin/run-backup.sh' >/dev/null 2>&1; then
  c1_pass=true
  c1_msg="/usr/local/bin/run-backup.sh is executable by backupops."
  score=$((score + 25))
fi

# Check 2 (25 pts): /etc/cron.d/nightly-backup exists, owned root:root, mode 0644, ends with newline
c2_pass=false
c2_msg="/etc/cron.d/nightly-backup does not exist."
if [ -f /etc/cron.d/nightly-backup ]; then
  _owner=$(stat -c '%U:%G' /etc/cron.d/nightly-backup 2>/dev/null || true)
  _mode=$(stat -c '%a' /etc/cron.d/nightly-backup 2>/dev/null || true)
  _last_char=$(tail -c 1 /etc/cron.d/nightly-backup 2>/dev/null | wc -l | tr -d ' ')
  if [ "$_owner" != "root:root" ]; then
    c2_msg="/etc/cron.d/nightly-backup must be owned by root:root (found ${_owner})."
  elif [ "$_mode" != "644" ]; then
    c2_msg="/etc/cron.d/nightly-backup must have mode 0644 (found ${_mode})."
  elif [ "$_last_char" != "1" ]; then
    c2_msg="/etc/cron.d/nightly-backup must end with a trailing newline."
  else
    c2_pass=true
    c2_msg="/etc/cron.d/nightly-backup is owned by root:root with mode 0644 and a trailing newline."
    score=$((score + 25))
  fi
fi

# Check 3 (25 pts): /etc/cron.d/nightly-backup schedules 30 2 * * * backupops /usr/local/bin/run-backup.sh
c3_pass=false
c3_msg="/etc/cron.d/nightly-backup does not schedule /usr/local/bin/run-backup.sh as backupops at 02:30 daily."
if [ -f /etc/cron.d/nightly-backup ]; then
  if grep -Eq '^[[:space:]]*30[[:space:]]+0?2[[:space:]]+\*[[:space:]]+\*[[:space:]]+\*[[:space:]]+backupops[[:space:]]+/usr/local/bin/run-backup\.sh([[:space:]]|$)' /etc/cron.d/nightly-backup; then
    c3_pass=true
    c3_msg="/etc/cron.d/nightly-backup schedules /usr/local/bin/run-backup.sh as backupops at 02:30 daily."
    score=$((score + 25))
  fi
fi

# Check 4 (25 pts): backupops user crontab schedules */15 * * * * /usr/local/bin/health-ping.sh
c4_pass=false
c4_msg="No crontab entry found for user backupops scheduling /usr/local/bin/health-ping.sh every 15 minutes."
_user_cron=$(crontab -u backupops -l 2>/dev/null || true)
if [ -n "$_user_cron" ]; then
  if printf '%s\n' "$_user_cron" | grep -Eq '^[[:space:]]*\*/15[[:space:]]+\*[[:space:]]+\*[[:space:]]+\*[[:space:]]+\*[[:space:]]+/usr/local/bin/health-ping\.sh([[:space:]]|$)'; then
    c4_pass=true
    c4_msg="User backupops crontab schedules /usr/local/bin/health-ping.sh every 15 minutes."
    score=$((score + 25))
  else
    c4_msg="User backupops has a crontab, but it does not match '*/15 * * * * /usr/local/bin/health-ping.sh' (ensure no username column is included)."
  fi
fi

overall=false
if [ "$score" -eq "$max_score" ]; then
  overall=true
fi

printf '{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"run-backup.sh is executable","passed":%s,"weight":25,"message":"%s"},{"name":"nightly-backup ownership and mode 0644","passed":%s,"weight":25,"message":"%s"},{"name":"nightly-backup daily 02:30 schedule","passed":%s,"weight":25,"message":"%s"},{"name":"backupops user crontab every 15m","passed":%s,"weight":25,"message":"%s"}]}\n' \
  "$overall" "$score" "$max_score" \
  "$c1_pass" "$c1_msg" \
  "$c2_pass" "$c2_msg" \
  "$c3_pass" "$c3_msg" \
  "$c4_pass" "$c4_msg"

if [ "$overall" = "true" ]; then
  exit 0
fi
exit 1
