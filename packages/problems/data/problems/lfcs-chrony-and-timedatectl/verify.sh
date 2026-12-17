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

# Check 1 (25 pts): System timezone set to UTC via timedatectl
c1_pass=false
c1_msg="System timezone is not set to UTC."
_tz=$(timedatectl show -p Timezone --value 2>/dev/null | tr -d '\r\n' || true)
if [ "$_tz" = "UTC" ] || [ "$_tz" = "Etc/UTC" ]; then
  c1_pass=true
  c1_msg="System timezone confirmed as ${_tz}."
  score=$((score + 25))
else
  c1_msg="Expected Timezone=UTC from timedatectl; got ${_tz:-unknown}."
fi

# Check 2 (25 pts): /etc/chrony/chrony.conf validated by chronyd -p with required directives
c2_pass=false
c2_msg="/etc/chrony/chrony.conf failed chronyd -p validation or is missing required directives."
_cfg="/etc/chrony/chrony.conf"
_parse_rc=1
if [ -f "$_cfg" ]; then
  chronyd -p >/dev/null 2>&1
  _parse_rc=$?
fi
_has_pool=false
_has_local=false
_has_allow=false
if [ -f "$_cfg" ]; then
  grep -qE '^[[:space:]]*pool[[:space:]]+0\.pool\.ntp\.org([[:space:]]+.*)?$' "$_cfg" 2>/dev/null && _has_pool=true
  grep -qE '^[[:space:]]*local[[:space:]]+stratum[[:space:]]+10([[:space:]]*(#.*)?)?$' "$_cfg" 2>/dev/null && _has_local=true
  grep -qE '^[[:space:]]*allow[[:space:]]+10\.0\.0\.0/8([[:space:]]*(#.*)?)?$' "$_cfg" 2>/dev/null && _has_allow=true
fi
if [ "$_parse_rc" -eq 0 ] && [ "$_has_pool" = "true" ] && [ "$_has_local" = "true" ] && [ "$_has_allow" = "true" ]; then
  c2_pass=true
  c2_msg="/etc/chrony/chrony.conf passed chronyd -p with pool 0.pool.ntp.org, local stratum 10, and allow 10.0.0.0/8."
  score=$((score + 25))
else
  c2_msg="chrony.conf mismatch: parse_rc=${_parse_rc}, pool=${_has_pool}, local_stratum_10=${_has_local}, allow_10_8=${_has_allow}."
fi

# Check 3 (25 pts): chrony.service active and enabled at boot
c3_pass=false
c3_msg="chrony.service is not both active and enabled."
_active=$(systemctl is-active chrony 2>/dev/null || true)
_enabled=$(systemctl is-enabled chrony 2>/dev/null || true)
if [ "$_active" = "active" ] && [ "$_enabled" = "enabled" ]; then
  c3_pass=true
  c3_msg="chrony.service is active and enabled."
  score=$((score + 25))
else
  c3_msg="chrony.service state mismatch: active=${_active:-unknown}, enabled=${_enabled:-unknown}."
fi

# Check 4 (25 pts): chronyc tracking responds cleanly
c4_pass=false
c4_msg="chronyc tracking did not respond cleanly."
_tracking=$(chronyc tracking 2>/dev/null || true)
_track_rc=$?
if [ "$_track_rc" -eq 0 ] && printf '%s\n' "$_tracking" | grep -q 'Reference ID' && printf '%s\n' "$_tracking" | grep -q 'Stratum'; then
  _stratum=$(printf '%s\n' "$_tracking" | awk -F: '/^Stratum/ { gsub(/^[[:space:]]+|[[:space:]]+$/, "", $2); print $2; exit }')
  c4_pass=true
  c4_msg="chronyc tracking responded cleanly (Stratum: ${_stratum:-ok})."
  score=$((score + 25))
else
  c4_msg="chronyc tracking failed (exit ${_track_rc})."
fi

overall=false
if [ "$score" -eq "$max_score" ]; then
  overall=true
fi

c1_msg_esc=$(json_escape "$c1_msg")
c2_msg_esc=$(json_escape "$c2_msg")
c3_msg_esc=$(json_escape "$c3_msg")
c4_msg_esc=$(json_escape "$c4_msg")

printf '{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"System timezone configured to UTC","passed":%s,"weight":25,"message":"%s"},{"name":"/etc/chrony/chrony.conf valid & complete","passed":%s,"weight":25,"message":"%s"},{"name":"chrony.service active and enabled","passed":%s,"weight":25,"message":"%s"},{"name":"chronyc tracking responds cleanly","passed":%s,"weight":25,"message":"%s"}]}\n' \
  "$overall" "$score" "$max_score" \
  "$c1_pass" "$c1_msg_esc" \
  "$c2_pass" "$c2_msg_esc" \
  "$c3_pass" "$c3_msg_esc" \
  "$c4_pass" "$c4_msg_esc"

if [ "$overall" = "true" ]; then
  exit 0
fi
exit 1
