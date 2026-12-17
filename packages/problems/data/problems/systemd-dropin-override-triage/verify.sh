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
UNIT="api-worker.service"
VENDOR_UNIT="/usr/lib/systemd/system/api-worker.service"
EXPECTED_SHA="1c4722af7e0179e77cedb4179bda7f9f65e42c677b6ce129df410544634f4ab9"
FULL_OVERRIDE="/etc/systemd/system/api-worker.service"
DROPIN_DIR="/etc/systemd/system/api-worker.service.d"

# Check 1 (25 pts): Vendor unit is untouched and no full replacement unit exists
c1_pass=false
c1_msg="Vendor unit /usr/lib/systemd/system/api-worker.service was modified or replaced."
if [ -e "$FULL_OVERRIDE" ]; then
  c1_msg="Found full replacement unit at /etc/systemd/system/api-worker.service; use a drop-in under ${DROPIN_DIR}/ instead."
elif [ -f "$VENDOR_UNIT" ]; then
  _actual_sha=$(sha256sum "$VENDOR_UNIT" 2>/dev/null | awk '{print $1}')
  if [ "$_actual_sha" = "$EXPECTED_SHA" ]; then
    c1_pass=true
    c1_msg="Vendor unit SHA-256 matches original package file with no full replacement unit."
    score=$((score + 25))
  else
    c1_msg="Vendor unit /usr/lib/systemd/system/api-worker.service checksum mismatch (do not edit vendor units directly)."
  fi
fi

# Check 2 (25 pts): Systemd drop-in override exists, is loaded, and daemon-reload is current
c2_pass=false
c2_msg="No active systemd drop-in override found under /etc/systemd/system/api-worker.service.d/."
_dropins=$(systemctl show -p DropInPaths --value "$UNIT" 2>/dev/null || true)
_need_reload=$(systemctl show -p NeedDaemonReload --value "$UNIT" 2>/dev/null || true)
_has_conf=false
for _f in "$DROPIN_DIR"/*.conf; do
  if [ -f "$_f" ]; then
    _has_conf=true
    break
  fi
done

if [ "$_has_conf" = "true" ] && [ "$_need_reload" = "no" ] && \
   printf '%s\n' "$_dropins" | grep -q '/etc/systemd/system/api-worker\.service\.d/'; then
  c2_pass=true
  c2_msg="Drop-in override under /etc/systemd/system/api-worker.service.d/ is loaded cleanly."
  score=$((score + 25))
else
  c2_msg="Drop-in not properly loaded (has_conf=${_has_conf}, NeedDaemonReload=${_need_reload:-unknown}, DropInPaths=${_dropins:-none})."
fi

# Check 3 (25 pts): Effective systemd properties (active, LimitNOFILE, MemoryMax, Env, ExecStartPre)
c3_pass=false
c3_msg="Effective systemd service properties do not meet requirements."
_active=$(systemctl is-active "$UNIT" 2>/dev/null || true)
_nofile=$(systemctl show -p LimitNOFILE --value "$UNIT" 2>/dev/null || echo "0")
_memmax=$(systemctl show -p MemoryMax --value "$UNIT" 2>/dev/null || echo "0")
_env=$(systemctl show -p Environment --value "$UNIT" 2>/dev/null || true)
_pre=$(systemctl show -p ExecStartPre --value "$UNIT" 2>/dev/null || true)

_nofile_ok=false
if [ -n "$_nofile" ] && [ "$_nofile" -ge 4096 ] 2>/dev/null; then
  _nofile_ok=true
fi

_mem_ok=false
if [ "$_memmax" = "infinity" ]; then
  _mem_ok=true
elif [ -n "$_memmax" ] && [ "$_memmax" -ge 134217728 ] 2>/dev/null; then
  _mem_ok=true
fi

_env_ok=false
if printf '%s\n' "$_env" | grep -Eq '(^|[[:space:]])API_WORKER_MODE=production([[:space:]]|$)'; then
  _env_ok=true
fi

_pre_ok=false
if [ -n "$_pre" ] && [ -d /run/api-worker ]; then
  if [ "$_active" = "active" ]; then
    _p=0
    while [ "$_p" -lt 12 ] && [ ! -f /run/api-worker/worker.pid ]; do
      sleep 0.25
      _p=$((_p + 1))
    done
  fi
  if [ -f /run/api-worker/worker.pid ]; then
    _pre_ok=true
  fi
fi

if [ "$_active" = "active" ] && [ "$_nofile_ok" = "true" ] && [ "$_mem_ok" = "true" ] && \
   [ "$_env_ok" = "true" ] && [ "$_pre_ok" = "true" ]; then
  c3_pass=true
  c3_msg="api-worker.service is active with LimitNOFILE>=4096, MemoryMax>=128M, API_WORKER_MODE=production, and ExecStartPre."
  score=$((score + 25))
else
  c3_msg="Service check failed: active=${_active:-unknown}, nofile_ok=${_nofile_ok} (${_nofile}), mem_ok=${_mem_ok} (${_memmax}), env_ok=${_env_ok}, pre_ok=${_pre_ok}."
fi

# Check 4 (25 pts): Healthy HTTP endpoint and system running state
c4_pass=false
c4_msg="api-worker HTTP health endpoint or systemd running state check failed."
_health=""
if [ "$_active" = "active" ]; then
  _h=0
  while [ "$_h" -lt 12 ]; do
    _health=$(curl -fsS --max-time 2 http://127.0.0.1:9200/health 2>/dev/null || true)
    if [ -n "$_health" ]; then
      break
    fi
    sleep 0.25
    _h=$((_h + 1))
  done
fi
_sys_state=$(systemctl is-system-running 2>/dev/null || true)
if [ -n "$_health" ]; then
  _st=$(printf '%s' "$_health" | jq -r '.status // empty' 2>/dev/null || true)
  _mode=$(printf '%s' "$_health" | jq -r '.mode // empty' 2>/dev/null || true)
  _h_nofile=$(printf '%s' "$_health" | jq -r '.nofile_soft // 0' 2>/dev/null || echo "0")
  if [ "$_st" = "healthy" ] && [ "$_mode" = "production" ] && \
     [ "$_h_nofile" -ge 4096 ] 2>/dev/null && [ "$_sys_state" = "running" ]; then
    c4_pass=true
    c4_msg="http://127.0.0.1:9200/health returned healthy JSON and systemctl is-system-running is running."
    score=$((score + 25))
  else
    c4_msg="Health/state mismatch: status=${_st:-none}, mode=${_mode:-none}, nofile_soft=${_h_nofile}, system_state=${_sys_state:-unknown}."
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

printf '{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"Vendor unit untouched (SHA-256)","passed":%s,"weight":25,"message":"%s"},{"name":"Drop-in override loaded cleanly","passed":%s,"weight":25,"message":"%s"},{"name":"Effective limits, env, and ExecStartPre","passed":%s,"weight":25,"message":"%s"},{"name":"Healthy HTTP response and running systemd state","passed":%s,"weight":25,"message":"%s"}]}\n' \
  "$overall" "$score" "$max_score" \
  "$c1_pass" "$c1_msg_esc" \
  "$c2_pass" "$c2_msg_esc" \
  "$c3_pass" "$c3_msg_esc" \
  "$c4_pass" "$c4_msg_esc"

if [ "$overall" = "true" ]; then
  exit 0
fi
exit 1
