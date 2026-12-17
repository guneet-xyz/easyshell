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
SVC_FILE="/etc/systemd/system/audit-snapshot.service"
TMR_FILE="/etc/systemd/system/audit-snapshot.timer"
SVC="audit-snapshot.service"
TMR="audit-snapshot.timer"

# Check 1 (25 pts): Unit files exist, service is oneshot, and systemd-analyze verify passes
c1_pass=false
c1_msg="Service or timer unit file is missing."
if [ -f "$SVC_FILE" ] && [ -f "$TMR_FILE" ]; then
  _svc_type=$(systemctl show -p Type --value "$SVC" 2>/dev/null || true)
  if [ "$_svc_type" != "oneshot" ]; then
    c1_msg="audit-snapshot.service must have Type=oneshot (got Type=${_svc_type:-unknown}; did you run systemctl daemon-reload?)."
  elif systemd-analyze verify "$SVC_FILE" "$TMR_FILE" >/dev/null 2>&1; then
    c1_pass=true
    c1_msg="Both unit files exist, service is Type=oneshot, and systemd-analyze verify passed."
    score=$((score + 25))
  else
    c1_msg="systemd-analyze verify failed on audit-snapshot.service / audit-snapshot.timer."
  fi
fi

# Check 2 (25 pts): Timer is enabled, active, reloaded, and scheduled in list-timers
c2_pass=false
c2_msg="audit-snapshot.timer is not active and enabled."
_enabled=$(systemctl is-enabled "$TMR" 2>/dev/null || true)
_active=$(systemctl is-active "$TMR" 2>/dev/null || true)
_reload_tmr=$(systemctl show -p NeedDaemonReload --value "$TMR" 2>/dev/null || true)
_reload_svc=$(systemctl show -p NeedDaemonReload --value "$SVC" 2>/dev/null || true)
_timers_out=$(systemctl list-timers --all --no-pager "$TMR" 2>/dev/null || true)

if [ "$_enabled" = "enabled" ] && [ "$_active" = "active" ] && \
   [ "$_reload_tmr" = "no" ] && [ "$_reload_svc" = "no" ] && \
   printf '%s\n' "$_timers_out" | grep -q 'audit-snapshot\.timer' && \
   printf '%s\n' "$_timers_out" | grep -q 'audit-snapshot\.service'; then
  c2_pass=true
  c2_msg="audit-snapshot.timer is enabled, active, reloaded, and scheduled to trigger audit-snapshot.service."
  score=$((score + 25))
else
  c2_msg="Expected enabled/active/reloaded timer in list-timers; got enabled=${_enabled:-unknown}, active=${_active:-unknown}, NeedDaemonReload=${_reload_tmr:-unknown}/${_reload_svc:-unknown}."
fi

# Check 3 (25 pts): Timer properties confirm Persistent=yes and 15-minute OnCalendar spec
c3_pass=false
c3_msg="Timer properties do not match OnCalendar=*:0/15 and Persistent=true."
_persistent=$(systemctl show -p Persistent --value "$TMR" 2>/dev/null || true)
_cal=$(systemctl show -p TimersCalendar --value "$TMR" 2>/dev/null || true)
_cal_ok=false
if printf '%s\n' "$_cal" | grep -Eq 'OnCalendar=.*\*:(0|00)/15(:00)?([[:space:]]|;|$)'; then
  _cal_ok=true
fi

if [ "$_persistent" = "yes" ] && [ "$_cal_ok" = "true" ]; then
  c3_pass=true
  c3_msg="Timer properties confirmed: Persistent=yes and 15-minute OnCalendar schedule."
  score=$((score + 25))
else
  c3_msg="Expected Persistent=yes and OnCalendar=*:0/15; got Persistent=${_persistent:-unknown}, TimersCalendar=${_cal:-none}."
fi

# Check 4 (25 pts): Live oneshot trigger produces verified snapshot artifact and journald entry
c4_pass=false
c4_msg="audit-snapshot.service did not produce a verified snapshot and journald entry."
if [ -f "$SVC_FILE" ] && systemctl start "$SVC" >/dev/null 2>&1; then
  _snap_ok=false
  for _f in /var/backups/audit/snapshot-*.log; do
    if [ -f "$_f" ] && grep -q '^SNAPSHOT_OK$' "$_f" 2>/dev/null; then
      _snap_ok=true
      break
    fi
  done

  _journal_ok=false
  _j=0
  while [ "$_j" -lt 10 ]; do
    if journalctl -u "$SVC" --no-pager 2>/dev/null | grep -q 'audit-snapshot: wrote /var/backups/audit/snapshot-'; then
      _journal_ok=true
      break
    fi
    sleep 0.2
    _j=$((_j + 1))
  done

  if [ "$_snap_ok" = "true" ] && [ "$_journal_ok" = "true" ]; then
    c4_pass=true
    c4_msg="systemctl start audit-snapshot.service wrote a verified snapshot and logged to systemd-journald."
    score=$((score + 25))
  else
    c4_msg="Service started, but snapshot_ok=${_snap_ok}, journal_ok=${_journal_ok}."
  fi
fi

overall=false
if [ "$score" -eq "$max_score" ]; then
  overall=true
fi

c1_msg_esc=$(json_escape "$c1_msg")
c2_msg_esc=$(json_escape "$c2_msg")
c3_msg_esc=$(json_escape "$c3_msg")
c4_msg_esc=$(json_escape "$c4_msg")

printf '{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"Unit files valid and Type=oneshot","passed":%s,"weight":25,"message":"%s"},{"name":"Timer active, enabled, and listed","passed":%s,"weight":25,"message":"%s"},{"name":"Calendar schedule and Persistent=true","passed":%s,"weight":25,"message":"%s"},{"name":"Live oneshot run, snapshot, and journald logs","passed":%s,"weight":25,"message":"%s"}]}\n' \
  "$overall" "$score" "$max_score" \
  "$c1_pass" "$c1_msg_esc" \
  "$c2_pass" "$c2_msg_esc" \
  "$c3_pass" "$c3_msg_esc" \
  "$c4_pass" "$c4_msg_esc"

if [ "$overall" = "true" ]; then
  exit 0
fi
exit 1
