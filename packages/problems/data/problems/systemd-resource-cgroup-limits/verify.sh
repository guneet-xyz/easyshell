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
UNIT="batch-indexer.service"

# Check 1 (25 pts): Service is active, enabled, and reloaded cleanly
c1_pass=false
c1_msg="batch-indexer.service is not active, enabled, and reloaded."
_active=$(systemctl is-active "$UNIT" 2>/dev/null || true)
_enabled=$(systemctl is-enabled "$UNIT" 2>/dev/null || true)
_need_reload=$(systemctl show -p NeedDaemonReload --value "$UNIT" 2>/dev/null || true)
_main_pid=$(systemctl show -p MainPID --value "$UNIT" 2>/dev/null || echo "0")

if [ "$_active" = "active" ] && [ "$_enabled" = "enabled" ] && [ "$_need_reload" = "no" ] && \
   [ -n "$_main_pid" ] && [ "$_main_pid" -gt 0 ] 2>/dev/null; then
  c1_pass=true
  c1_msg="batch-indexer.service is active (MainPID=${_main_pid}), enabled, and loaded cleanly."
  score=$((score + 25))
else
  c1_msg="Expected active/enabled/NeedDaemonReload=no; got active=${_active:-unknown}, enabled=${_enabled:-unknown}, NeedDaemonReload=${_need_reload:-unknown}, MainPID=${_main_pid:-0}."
fi

# Check 2 (25 pts): Effective systemd cgroup & sandboxing properties
c2_pass=false
c2_msg="Effective systemd resource limits or sandboxing properties do not match requirements."
_mem_max=$(systemctl show -p MemoryMax --value "$UNIT" 2>/dev/null || true)
_cpu_quota=$(systemctl show -p CPUQuotaPerSecUSec --value "$UNIT" 2>/dev/null || true)
_tasks_max=$(systemctl show -p TasksMax --value "$UNIT" 2>/dev/null || true)
_priv_tmp=$(systemctl show -p PrivateTmp --value "$UNIT" 2>/dev/null || true)
_no_new_privs=$(systemctl show -p NoNewPrivileges --value "$UNIT" 2>/dev/null || true)

_bad=""
[ "$_mem_max" = "100663296" ] || _bad="${_bad} MemoryMax=${_mem_max:-unset}"
[ "$_cpu_quota" = "500ms" ] || _bad="${_bad} CPUQuotaPerSecUSec=${_cpu_quota:-unset}"
[ "$_tasks_max" = "32" ] || _bad="${_bad} TasksMax=${_tasks_max:-unset}"
[ "$_priv_tmp" = "yes" ] || _bad="${_bad} PrivateTmp=${_priv_tmp:-unset}"
[ "$_no_new_privs" = "yes" ] || _bad="${_bad} NoNewPrivileges=${_no_new_privs:-unset}"

if [ -z "$_bad" ]; then
  c2_pass=true
  c2_msg="Confirmed MemoryMax=96M (100663296), CPUQuota=50% (500ms), TasksMax=32, PrivateTmp=yes, NoNewPrivileges=yes."
  score=$((score + 25))
else
  c2_msg="Unit property mismatch:${_bad}."
fi

# Check 3 (25 pts): Live kernel cgroup v2 enforcement & process NoNewPrivs
c3_pass=false
c3_msg="Live /sys/fs/cgroup v2 limits or process NoNewPrivs not enforced."
_cg=$(systemctl show -p ControlGroup --value "$UNIT" 2>/dev/null || true)
_cg_mem=""
_cg_pids=""
_proc_nnp=""
if [ -n "$_cg" ] && [ -d "/sys/fs/cgroup${_cg}" ]; then
  [ -f "/sys/fs/cgroup${_cg}/memory.max" ] && _cg_mem=$(cat "/sys/fs/cgroup${_cg}/memory.max" 2>/dev/null | tr -d '[:space:]' || true)
  [ -f "/sys/fs/cgroup${_cg}/pids.max" ] && _cg_pids=$(cat "/sys/fs/cgroup${_cg}/pids.max" 2>/dev/null | tr -d '[:space:]' || true)
fi
if [ -n "$_main_pid" ] && [ "$_main_pid" -gt 0 ] 2>/dev/null && [ -r "/proc/${_main_pid}/status" ]; then
  _proc_nnp=$(awk '/^NoNewPrivs:/ {print $2}' "/proc/${_main_pid}/status" 2>/dev/null | tr -d '[:space:]' || true)
fi

if [ "$_cg_mem" = "100663296" ] && [ "$_cg_pids" = "32" ] && [ "$_proc_nnp" = "1" ]; then
  c3_pass=true
  c3_msg="Live cgroup v2 verified at /sys/fs/cgroup${_cg} (memory.max=100663296, pids.max=32) and process NoNewPrivs=1."
  score=$((score + 25))
else
  c3_msg="Live kernel enforcement mismatch: cgroup=${_cg:-none}, memory.max=${_cg_mem:-missing}, pids.max=${_cg_pids:-missing}, proc_NoNewPrivs=${_proc_nnp:-missing} (did you restart the service?)."
fi

# Check 4 (25 pts): Service stays healthy under confinement
c4_pass=false
c4_msg="batch-indexer HTTP health endpoint http://127.0.0.1:9310/health did not report healthy confined state."
_health=""
if [ "$_active" = "active" ]; then
  _h=0
  while [ "$_h" -lt 12 ]; do
    _health=$(curl -fsS --max-time 2 http://127.0.0.1:9310/health 2>/dev/null || true)
    if [ -n "$_health" ]; then
      break
    fi
    sleep 0.25
    _h=$((_h + 1))
  done
fi
if [ -n "$_health" ]; then
  _st=$(printf '%s' "$_health" | jq -r '.status // empty' 2>/dev/null || true)
  _svc=$(printf '%s' "$_health" | jq -r '.service // empty' 2>/dev/null || true)
  _h_nnp=$(printf '%s' "$_health" | jq -r '.no_new_privs // 0' 2>/dev/null || echo "0")
  _h_tmp=$(printf '%s' "$_health" | jq -r '.tmp_marker // false' 2>/dev/null || true)
  if [ "$_st" = "ok" ] && [ "$_svc" = "batch-indexer" ] && [ "$_h_nnp" = "1" ] && [ "$_h_tmp" = "true" ]; then
    c4_pass=true
    c4_msg="http://127.0.0.1:9310/health returned healthy JSON with no_new_privs=1 and private /tmp writable."
    score=$((score + 25))
  else
    c4_msg="Health payload mismatch: status=${_st:-none}, service=${_svc:-none}, no_new_privs=${_h_nnp}, tmp_marker=${_h_tmp}."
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

printf '{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"Service active, enabled, and reloaded","passed":%s,"weight":25,"message":"%s"},{"name":"Cgroup limits and sandboxing unit properties","passed":%s,"weight":25,"message":"%s"},{"name":"Live kernel cgroup v2 & NoNewPrivs enforcement","passed":%s,"weight":25,"message":"%s"},{"name":"Service healthy under confinement","passed":%s,"weight":25,"message":"%s"}]}\n' \
  "$overall" "$score" "$max_score" \
  "$c1_pass" "$c1_msg_esc" \
  "$c2_pass" "$c2_msg_esc" \
  "$c3_pass" "$c3_msg_esc" \
  "$c4_pass" "$c4_msg_esc"

if [ "$overall" = "true" ]; then
  exit 0
fi
exit 1
