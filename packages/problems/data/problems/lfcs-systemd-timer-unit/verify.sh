#!/bin/sh
set -u

score=0
max_score=100
SVC="/etc/systemd/system/db-cleanup.service"
TMR="/etc/systemd/system/db-cleanup.timer"
LINK="/etc/systemd/system/timers.target.wants/db-cleanup.timer"

section_lines() {
  awk -v target="$2" '
    /^[[:space:]]*\[.*\][[:space:]]*$/ {
      s = $0
      gsub(/^[[:space:]]*\[|\][[:space:]]*$/, "", s)
      in_sec = (s == target)
      next
    }
    in_sec && !/^[[:space:]]*([#;]|$)/ {
      gsub(/^[[:space:]]+|[[:space:]]+$/, "", $0)
      print $0
    }
  ' "$1" 2>/dev/null
}

# Check 1 (25 pts): db-cleanup.service defines oneshot service as dbops
c1_pass=false
c1_msg="Service unit /etc/systemd/system/db-cleanup.service does not exist."
if [ -f "$SVC" ]; then
  _svc_sec=$(section_lines "$SVC" "Service")
  _missing=""
  printf '%s\n' "$_svc_sec" | grep -Eq '^Type=oneshot$' || _missing="${_missing} Type=oneshot"
  printf '%s\n' "$_svc_sec" | grep -Eq '^User=dbops$' || _missing="${_missing} User=dbops"
  printf '%s\n' "$_svc_sec" | grep -Eq '^ExecStart=/usr/local/bin/db-cleanup\.sh$' || _missing="${_missing} ExecStart=/usr/local/bin/db-cleanup.sh"
  if [ -z "$_missing" ]; then
    c1_pass=true
    c1_msg="db-cleanup.service configures Type=oneshot, User=dbops, and ExecStart=/usr/local/bin/db-cleanup.sh."
    score=$((score + 25))
  else
    c1_msg="db-cleanup.service [Service] is missing or has incorrect directive(s):${_missing}."
  fi
fi

# Check 2 (25 pts): db-cleanup.timer defines schedule, persistence, delay, and timers.target
c2_pass=false
c2_msg="Timer unit /etc/systemd/system/db-cleanup.timer does not exist."
if [ -f "$TMR" ]; then
  _tmr_sec=$(section_lines "$TMR" "Timer")
  _inst_sec=$(section_lines "$TMR" "Install")
  _missing=""
  printf '%s\n' "$_tmr_sec" | grep -Eq '^OnCalendar=\*-\*-\*[[:space:]]+03:15:00$' || _missing="${_missing} OnCalendar=*-*-* 03:15:00"
  printf '%s\n' "$_tmr_sec" | grep -Eq '^Persistent=(true|yes)$' || _missing="${_missing} Persistent=true"
  printf '%s\n' "$_tmr_sec" | grep -Eq '^RandomizedDelaySec=(5m|5min|300s?)$' || _missing="${_missing} RandomizedDelaySec=5m"
  printf '%s\n' "$_inst_sec" | grep -Eq '^WantedBy=(.*[[:space:]])?timers\.target([[:space:]].*)?$' || _missing="${_missing} WantedBy=timers.target"
  if [ -z "$_missing" ]; then
    c2_pass=true
    c2_msg="db-cleanup.timer configures OnCalendar, Persistent=true, RandomizedDelaySec=5m, and WantedBy=timers.target."
    score=$((score + 25))
  else
    c2_msg="db-cleanup.timer is missing or has incorrect directive(s):${_missing}."
  fi
fi

# Check 3 (25 pts): timer symlink enabled under /etc/systemd/system/timers.target.wants/db-cleanup.timer
c3_pass=false
c3_msg="Enablement symlink /etc/systemd/system/timers.target.wants/db-cleanup.timer is missing."
if [ -L "$LINK" ]; then
  _target=$(readlink -f "$LINK" 2>/dev/null || true)
  if [ "$_target" = "$TMR" ] && [ -f "$TMR" ]; then
    c3_pass=true
    c3_msg="Timer is enabled via symlink /etc/systemd/system/timers.target.wants/db-cleanup.timer."
    score=$((score + 25))
  else
    c3_msg="Symlink $LINK points to ${_target:-nothing}, expected $TMR."
  fi
elif [ -e "$LINK" ]; then
  c3_msg="$LINK exists but is not a symbolic link to $TMR."
fi

# Check 4 (25 pts): systemd-analyze verify passes on both units
c4_pass=false
c4_msg="systemd-analyze verify failed on db-cleanup.service / db-cleanup.timer."
if [ -f "$SVC" ] && [ -f "$TMR" ]; then
  if systemd-analyze verify "$SVC" "$TMR" >/dev/null 2>&1; then
    c4_pass=true
    c4_msg="systemd-analyze verify passed cleanly on both units."
    score=$((score + 25))
  fi
fi

overall=false
if [ "$score" -eq "$max_score" ]; then
  overall=true
fi

printf '{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"db-cleanup.service oneshot config","passed":%s,"weight":25,"message":"%s"},{"name":"db-cleanup.timer schedule and options","passed":%s,"weight":25,"message":"%s"},{"name":"Timer enabled in timers.target.wants","passed":%s,"weight":25,"message":"%s"},{"name":"systemd-analyze verify passes","passed":%s,"weight":25,"message":"%s"}]}\n' \
  "$overall" "$score" "$max_score" \
  "$c1_pass" "$c1_msg" \
  "$c2_pass" "$c2_msg" \
  "$c3_pass" "$c3_msg" \
  "$c4_pass" "$c4_msg"

if [ "$overall" = "true" ]; then
  exit 0
fi
exit 1
