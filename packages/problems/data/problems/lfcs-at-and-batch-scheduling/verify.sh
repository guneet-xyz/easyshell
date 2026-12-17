#!/bin/sh
set -u

if [ -x /.easyshell-ro/busybox ]; then
  _BB="/.easyshell-ro/busybox"
else
  _BB=""
fi

json_escape() {
  if [ -n "$_BB" ]; then
    printf '%s' "$1" \
      | "$_BB" tr '\r\n\t' '   ' \
      | "$_BB" tr -d '\000-\037\177' \
      | "$_BB" cut -c1-240 \
      | "$_BB" sed -e 's/\\/\\\\/g' -e 's/"/\\"/g'
  else
    printf '%s' "$1" \
      | tr '\r\n\t' '   ' \
      | tr -d '\000-\037\177' \
      | cut -c1-240 \
      | sed -e 's/\\/\\\\/g' -e 's/"/\\"/g'
  fi
}

score=0
max_score=100

# Check 1 (25 pts): atd.service active and enabled
c1_pass=false
c1_msg="atd.service is not both active and enabled."
_atd_active=$(systemctl is-active atd 2>/dev/null || true)
_atd_enabled=$(systemctl is-enabled atd 2>/dev/null || true)
if [ "$_atd_active" = "active" ] && [ "$_atd_enabled" = "enabled" ]; then
  c1_pass=true
  c1_msg="atd.service is active and enabled."
  score=$((score + 25))
else
  c1_msg="atd.service mismatch: active=${_atd_active:-unknown}, enabled=${_atd_enabled:-unknown}."
fi

# Check 2 (25 pts): /etc/at.allow restricts access strictly to root and opsadmin, and /etc/at.deny removed
c2_pass=false
c2_msg="/etc/at.allow must allow strictly root and opsadmin, and /etc/at.deny must be removed."
_allow_users=""
if [ -f /etc/at.allow ]; then
  _allow_users=$(awk '!/^[[:space:]]*(#|$)/ { gsub(/^[[:space:]]+|[[:space:]]+$/, "", $0); print }' /etc/at.allow 2>/dev/null | sort -u | tr '\n' ',' | sed 's/,$//' || true)
fi
_deny_exists=false
if [ -e /etc/at.deny ]; then
  _deny_exists=true
fi
if [ "$_allow_users" = "opsadmin,root" ] && [ "$_deny_exists" = "false" ]; then
  c2_pass=true
  c2_msg="/etc/at.allow restricts access strictly to opsadmin and root, and /etc/at.deny is removed."
  score=$((score + 25))
else
  c2_msg="Access file mismatch: at.allow=[${_allow_users:-missing}], at.deny_exists=${_deny_exists}."
fi

# Check 3 (25 pts): Unprivileged user contractor is actively denied atq access
c3_pass=false
c3_msg="User contractor is still permitted to run atq."
_c_rc=0
su -s /bin/sh contractor -c 'atq' </dev/null >/dev/null 2>&1 || _c_rc=$?
if [ "$_c_rc" -ne 0 ]; then
  c3_pass=true
  c3_msg="Confirmed user contractor is denied access to at/atq (exit ${_c_rc})."
  score=$((score + 25))
else
  c3_msg="Expected su contractor -c atq to fail, but it succeeded (exit 0)."
fi

# Check 4 (25 pts): Queued at job owned by opsadmin invokes /usr/local/bin/nightly-report
c4_pass=false
c4_msg="No queued at job owned by opsadmin invoking /usr/local/bin/nightly-report was found."
_ops_jobs=$(atq 2>/dev/null | awk '$NF == "opsadmin" { print $1 }' || true)
_matched_job=""
for jid in $_ops_jobs; do
  if at -c "$jid" 2>/dev/null | grep -q '/usr/local/bin/nightly-report'; then
    _matched_job="$jid"
    break
  fi
done
if [ -n "$_matched_job" ]; then
  c4_pass=true
  c4_msg="Verified queued at job #${_matched_job} owned by opsadmin runs /usr/local/bin/nightly-report."
  score=$((score + 25))
else
  c4_msg="No matching opsadmin at job found (opsadmin job IDs: ${_ops_jobs:-none})."
fi

overall=false
if [ "$score" -eq "$max_score" ]; then
  overall=true
fi

c1_msg_esc=$(json_escape "$c1_msg")
c2_msg_esc=$(json_escape "$c2_msg")
c3_msg_esc=$(json_escape "$c3_msg")
c4_msg_esc=$(json_escape "$c4_msg")

printf '{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"atd.service active and enabled","passed":%s,"weight":25,"message":"%s"},{"name":"/etc/at.allow restricts to root & opsadmin","passed":%s,"weight":25,"message":"%s"},{"name":"User contractor denied atq access","passed":%s,"weight":25,"message":"%s"},{"name":"Queued opsadmin job runs nightly-report","passed":%s,"weight":25,"message":"%s"}]}\n' \
  "$overall" "$score" "$max_score" \
  "$c1_pass" "$c1_msg_esc" \
  "$c2_pass" "$c2_msg_esc" \
  "$c3_pass" "$c3_msg_esc" \
  "$c4_pass" "$c4_msg_esc"

if [ "$overall" = "true" ]; then
  exit 0
fi
exit 1
