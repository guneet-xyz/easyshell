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

_jconf="/etc/systemd/journald.conf.d/persistent.conf"

# Check 1 (25 pts): /etc/systemd/journald.conf.d/persistent.conf configured with Storage, SystemMaxUse, MaxRetentionSec
c1_pass=false
c1_msg="/etc/systemd/journald.conf.d/persistent.conf is missing or incomplete."
_has_sec=false
_has_stor=false
_has_max=false
_has_ret=false
if [ -f "$_jconf" ]; then
  grep -qE '^[[:space:]]*\[Journal\][[:space:]]*$' "$_jconf" 2>/dev/null && _has_sec=true
  grep -qE '^[[:space:]]*Storage[[:space:]]*=[[:space:]]*persistent([[:space:]]*(#.*)?)?$' "$_jconf" 2>/dev/null && _has_stor=true
  grep -qE '^[[:space:]]*SystemMaxUse[[:space:]]*=[[:space:]]*128M([[:space:]]*(#.*)?)?$' "$_jconf" 2>/dev/null && _has_max=true
  grep -qE '^[[:space:]]*MaxRetentionSec[[:space:]]*=[[:space:]]*(7day|7days|7d|1week|1w)([[:space:]]*(#.*)?)?$' "$_jconf" 2>/dev/null && _has_ret=true
fi
if [ "$_has_sec" = "true" ] && [ "$_has_stor" = "true" ] && [ "$_has_max" = "true" ] && [ "$_has_ret" = "true" ]; then
  c1_pass=true
  c1_msg="Drop-in /etc/systemd/journald.conf.d/persistent.conf configures Storage=persistent, SystemMaxUse=128M, MaxRetentionSec=7day."
  score=$((score + 25))
else
  c1_msg="journald drop-in mismatch: section=${_has_sec}, storage=${_has_stor}, max_use=${_has_max}, retention=${_has_ret}."
fi

# Check 2 (25 pts): systemd-journald active and live .journal files persisted in /var/log/journal/<machine-id>
c2_pass=false
c2_msg="Persistent journal files not found under /var/log/journal/<machine-id> or systemd-journald inactive."
_jd_active=$(systemctl is-active systemd-journald 2>/dev/null || true)
_mid=$(cat /etc/machine-id 2>/dev/null | tr -d '[:space:]' || true)
_jcount=0
if [ -n "$_mid" ] && [ -d "/var/log/journal/${_mid}" ]; then
  _jcount=$(find "/var/log/journal/${_mid}" -maxdepth 1 -type f -name '*.journal' 2>/dev/null | wc -l | tr -d '[:space:]' || echo "0")
fi
if [ "$_jd_active" = "active" ] && [ "${_jcount:-0}" -ge 1 ] 2>/dev/null; then
  c2_pass=true
  c2_msg="systemd-journald active with ${_jcount} persistent .journal file(s) under /var/log/journal/${_mid}."
  score=$((score + 25))
else
  c2_msg="Persistent journal check failed: journald=${_jd_active:-unknown}, dir_exists=$([ -n "$_mid" ] && [ -d "/var/log/journal/${_mid}" ] && echo true || echo false), journal_files=${_jcount:-0}."
fi

# Check 3 (25 pts): Custom /etc/systemd/system/app-stack.target authored and active
c3_pass=false
c3_msg="Custom target /etc/systemd/system/app-stack.target is missing, misconfigured, or inactive."
_t_file="/etc/systemd/system/app-stack.target"
_t_active=$(systemctl is-active app-stack.target 2>/dev/null || true)
_t_req=$(systemctl show -p Requires --value app-stack.target 2>/dev/null || true)
_t_after=$(systemctl show -p After --value app-stack.target 2>/dev/null || true)
_t_iso=$(systemctl show -p AllowIsolate --value app-stack.target 2>/dev/null || true)
_req_ok=false
_after_ok=false
case " $_t_req " in *" multi-user.target "*) _req_ok=true ;; esac
case " $_t_after " in *" multi-user.target "*) _after_ok=true ;; esac
if [ -f "$_t_file" ] && [ "$_t_active" = "active" ] && [ "$_req_ok" = "true" ] && [ "$_after_ok" = "true" ] && [ "$_t_iso" = "yes" ]; then
  c3_pass=true
  c3_msg="app-stack.target active with Requires=multi-user.target, After=multi-user.target, and AllowIsolate=yes."
  score=$((score + 25))
else
  c3_msg="app-stack.target mismatch: exists=$([ -f "$_t_file" ] && echo true || echo false), active=${_t_active:-unknown}, req_mu=${_req_ok}, after_mu=${_after_ok}, isolate=${_t_iso:-unknown}."
fi

# Check 4 (25 pts): app-worker.service wanted by app-stack.target and active
c4_pass=false
c4_msg="app-worker.service is not wanted by app-stack.target or is not active."
_w_active=$(systemctl is-active app-worker.service 2>/dev/null || true)
_t_wants=$(systemctl show -p Wants --value app-stack.target 2>/dev/null || true)
_wants_ok=false
case " $_t_wants " in *" app-worker.service "*) _wants_ok=true ;; esac
if [ "$_wants_ok" = "true" ] && [ "$_w_active" = "active" ]; then
  c4_pass=true
  c4_msg="app-worker.service is wired into app-stack.target (Wants) and is active."
  score=$((score + 25))
else
  c4_msg="Worker wiring mismatch: wanted_by_target=${_wants_ok}, worker_active=${_w_active:-unknown}."
fi

overall=false
if [ "$score" -eq "$max_score" ]; then
  overall=true
fi

c1_msg_esc=$(json_escape "$c1_msg")
c2_msg_esc=$(json_escape "$c2_msg")
c3_msg_esc=$(json_escape "$c3_msg")
c4_msg_esc=$(json_escape "$c4_msg")

printf '{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"Persistent journald drop-in configured","passed":%s,"weight":25,"message":"%s"},{"name":"Live .journal files under /var/log/journal","passed":%s,"weight":25,"message":"%s"},{"name":"Custom app-stack.target configured & active","passed":%s,"weight":25,"message":"%s"},{"name":"app-worker.service wanted by target & active","passed":%s,"weight":25,"message":"%s"}]}\n' \
  "$overall" "$score" "$max_score" \
  "$c1_pass" "$c1_msg_esc" \
  "$c2_pass" "$c2_msg_esc" \
  "$c3_pass" "$c3_msg_esc" \
  "$c4_pass" "$c4_msg_esc"

if [ "$overall" = "true" ]; then
  exit 0
fi
exit 1
