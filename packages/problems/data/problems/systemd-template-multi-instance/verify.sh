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
TMPL="/etc/systemd/system/shard-worker@.service"
PORTS="8101 8102 8103"

# Check 1 (25 pts): Parameterized template unit exists, no hardcoded instance files, verify passes
c1_pass=false
c1_msg="Template unit /etc/systemd/system/shard-worker@.service is missing or invalid."
_hardcoded=""
for _p in $PORTS; do
  [ ! -e "/etc/systemd/system/shard-worker@${_p}.service" ] || _hardcoded="${_hardcoded} shard-worker@${_p}.service"
  [ ! -e "/etc/systemd/system/shard-worker-${_p}.service" ] || _hardcoded="${_hardcoded} shard-worker-${_p}.service"
done

if [ -n "$_hardcoded" ]; then
  c1_msg="Found hardcoded instance unit files:${_hardcoded}; use a single template unit ${TMPL}."
elif [ ! -f "$TMPL" ]; then
  c1_msg="Missing template unit ${TMPL}."
elif ! grep -Eq '^[[:space:]]*ExecStart=.*%[iI]' "$TMPL"; then
  c1_msg="Template unit ${TMPL} must parameterize ExecStart= with %i."
elif ! systemd-analyze verify "$TMPL" >/dev/null 2>&1; then
  c1_msg="systemd-analyze verify failed on ${TMPL}."
else
  _frag_bad=""
  for _p in $PORTS; do
    _fp=$(systemctl show -p FragmentPath --value "shard-worker@${_p}.service" 2>/dev/null || true)
    [ "$_fp" = "$TMPL" ] || _frag_bad="${_frag_bad} ${_p}:${_fp:-none}"
  done
  if [ -z "$_frag_bad" ]; then
    c1_pass=true
    c1_msg="Template unit ${TMPL} passed systemd-analyze verify and backs all three shard instances."
    score=$((score + 25))
  else
    c1_msg="Instances are not all backed by ${TMPL}:${_frag_bad}."
  fi
fi

# Check 2 (25 pts): All 3 instances are enabled, active, reloaded, and Restart=on-failure
c2_pass=false
c2_msg="One or more shard-worker@<port> instances are not enabled, active, reloaded, or Restart=on-failure."
_c2_bad=""
for _p in $PORTS; do
  _u="shard-worker@${_p}.service"
  _en=$(systemctl is-enabled "$_u" 2>/dev/null || true)
  _act=$(systemctl is-active "$_u" 2>/dev/null || true)
  _rel=$(systemctl show -p NeedDaemonReload --value "$_u" 2>/dev/null || true)
  _rst=$(systemctl show -p Restart --value "$_u" 2>/dev/null || true)
  if [ "$_en" != "enabled" ] || [ "$_act" != "active" ] || [ "$_rel" != "no" ] || [ "$_rst" != "on-failure" ]; then
    _c2_bad="${_c2_bad} ${_p}(en=${_en:-?},act=${_act:-?},rel=${_rel:-?},rst=${_rst:-?})"
  fi
done
if [ -z "$_c2_bad" ]; then
  c2_pass=true
  c2_msg="All 3 instances (8101, 8102, 8103) are enabled, active, reloaded, and configured with Restart=on-failure."
  score=$((score + 25))
else
  c2_msg="Instance state mismatch:${_c2_bad}."
fi

# Check 3 (25 pts): All 3 live HTTP /status endpoints return distinct shards, ports, dirs, and PIDs
c3_pass=false
c3_msg="One or more shard-worker /status HTTP endpoints failed verification."
_c3_bad=""
_pids=""
for _p in $PORTS; do
  _body=""
  _try=0
  while [ "$_try" -lt 12 ]; do
    _body=$(curl -fsS --max-time 2 "http://127.0.0.1:${_p}/status" 2>/dev/null || true)
    if [ -n "$_body" ]; then
      break
    fi
    sleep 0.25
    _try=$((_try + 1))
  done
  if [ -z "$_body" ]; then
    _c3_bad="${_c3_bad} ${_p}:unreachable"
    continue
  fi
  _st=$(printf '%s' "$_body" | jq -r '.status // empty' 2>/dev/null || true)
  _sh=$(printf '%s' "$_body" | jq -r '.shard // empty' 2>/dev/null || true)
  _pt=$(printf '%s' "$_body" | jq -r '.port // 0' 2>/dev/null || echo "0")
  _dd=$(printf '%s' "$_body" | jq -r '.data_dir // empty' 2>/dev/null || true)
  _pid=$(printf '%s' "$_body" | jq -r '.pid // 0' 2>/dev/null || echo "0")
  if [ "$_st" != "ok" ] || [ "$_sh" != "$_p" ] || [ "$_pt" != "$_p" ] || \
     [ "$_dd" != "/var/lib/shard-worker/${_p}" ] || ! [ "$_pid" -gt 0 ] 2>/dev/null; then
    _c3_bad="${_c3_bad} ${_p}(st=${_st:-?},sh=${_sh:-?},dd=${_dd:-?},pid=${_pid})"
  else
    _pids="${_pids}${_pid}\n"
  fi
done

_unique_pids=$(printf '%b' "$_pids" | sort -u | grep -c '^[0-9][0-9]*$' || true)
if [ -z "$_c3_bad" ] && [ "$_unique_pids" -eq 3 ]; then
  c3_pass=true
  c3_msg="All 3 live /status endpoints (8101, 8102, 8103) responded with distinct PIDs, shard IDs, and data dirs."
  score=$((score + 25))
else
  c3_msg="Endpoint check failed (unique_pids=${_unique_pids}):${_c3_bad}."
fi

# Check 4 (25 pts): Per-instance state directories and shard.json metadata files exist on disk
c4_pass=false
c4_msg="Per-instance state directories under /var/lib/shard-worker/<port> are missing or invalid."
_c4_bad=""
for _p in $PORTS; do
  _f="/var/lib/shard-worker/${_p}/shard.json"
  if [ ! -f "$_f" ]; then
    _c4_bad="${_c4_bad} missing:${_f}"
  else
    _fsh=$(jq -r '.shard // empty' "$_f" 2>/dev/null || true)
    _fdd=$(jq -r '.data_dir // empty' "$_f" 2>/dev/null || true)
    if [ "$_fsh" != "$_p" ] || [ "$_fdd" != "/var/lib/shard-worker/${_p}" ]; then
      _c4_bad="${_c4_bad} bad_meta:${_p}"
    fi
  fi
done
if [ -z "$_c4_bad" ]; then
  c4_pass=true
  c4_msg="Verified isolated per-instance shard.json markers under /var/lib/shard-worker/{8101,8102,8103}."
  score=$((score + 25))
else
  c4_msg="Data directory check failed:${_c4_bad}."
fi

overall=false
if [ "$score" -eq "$max_score" ]; then
  overall=true
fi

c1_msg_esc=$(json_escape "$c1_msg")
c2_msg_esc=$(json_escape "$c2_msg")
c3_msg_esc=$(json_escape "$c3_msg")
c4_msg_esc=$(json_escape "$c4_msg")

printf '{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"Template unit valid and backs all instances","passed":%s,"weight":25,"message":"%s"},{"name":"All 3 instances enabled, active, and resilient","passed":%s,"weight":25,"message":"%s"},{"name":"Live /status endpoints with distinct shards","passed":%s,"weight":25,"message":"%s"},{"name":"Isolated per-instance state directories","passed":%s,"weight":25,"message":"%s"}]}\n' \
  "$overall" "$score" "$max_score" \
  "$c1_pass" "$c1_msg_esc" \
  "$c2_pass" "$c2_msg_esc" \
  "$c3_pass" "$c3_msg_esc" \
  "$c4_pass" "$c4_msg_esc"

if [ "$overall" = "true" ]; then
  exit 0
fi
exit 1
