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
UNIT="metrics-collector.service"

# Check 1 (25 pts): Service is active, enabled, and reloaded cleanly
c1_pass=false
c1_msg="metrics-collector.service is not active and enabled."
_active=$(systemctl is-active "$UNIT" 2>/dev/null || true)
_enabled=$(systemctl is-enabled "$UNIT" 2>/dev/null || true)
_need_reload=$(systemctl show -p NeedDaemonReload --value "$UNIT" 2>/dev/null || true)

if [ "$_active" = "active" ] && [ "$_enabled" = "enabled" ] && [ "$_need_reload" = "no" ]; then
  c1_pass=true
  c1_msg="metrics-collector.service is active, enabled, and loaded cleanly."
  score=$((score + 25))
else
  c1_msg="Expected active/enabled/NeedDaemonReload=no; got active=${_active:-unknown}, enabled=${_enabled:-unknown}, NeedDaemonReload=${_need_reload:-unknown}."
fi

# Check 2 (25 pts): Effective systemd unit properties
c2_pass=false
c2_msg="Effective unit properties do not match requirements."
_restart=$(systemctl show -p Restart --value "$UNIT" 2>/dev/null || true)
_user=$(systemctl show -p User --value "$UNIT" 2>/dev/null || true)
_workdir=$(systemctl show -p WorkingDirectory --value "$UNIT" 2>/dev/null || true)
_main_pid=$(systemctl show -p MainPID --value "$UNIT" 2>/dev/null || echo "0")
_proc_user=""
if [ -n "$_main_pid" ] && [ "$_main_pid" -gt 0 ] 2>/dev/null; then
  _proc_user=$(ps -p "$_main_pid" -o user= 2>/dev/null | tr -d '[:space:]' || true)
fi

_bad=""
[ "$_restart" = "on-failure" ] || _bad="${_bad} Restart=${_restart:-unset}"
[ "$_user" = "metrics" ] || _bad="${_bad} User=${_user:-unset}"
[ "$_workdir" = "/var/lib/metrics-collector" ] || _bad="${_bad} WorkingDirectory=${_workdir:-unset}"
[ "$_proc_user" = "metrics" ] || _bad="${_bad} process_user=${_proc_user:-none}"

if [ -z "$_bad" ]; then
  c2_pass=true
  c2_msg="Effective properties confirmed: User=metrics, WorkingDirectory=/var/lib/metrics-collector, Restart=on-failure."
  score=$((score + 25))
else
  c2_msg="Incorrect effective unit properties:${_bad}."
fi

# Check 3 (25 pts): Live HTTP /health endpoint returns healthy JSON
c3_pass=false
c3_msg="HTTP health endpoint http://127.0.0.1:9108/health did not return healthy metrics-collector JSON."
_health=""
if [ "$_active" = "active" ]; then
  _h=0
  while [ "$_h" -lt 12 ]; do
    _health=$(curl -fsS --max-time 2 http://127.0.0.1:9108/health 2>/dev/null || true)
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
  _usr=$(printf '%s' "$_health" | jq -r '.user // empty' 2>/dev/null || true)
  _ver=$(printf '%s' "$_health" | jq -r '.version // empty' 2>/dev/null || true)
  if [ "$_st" = "ok" ] && [ "$_svc" = "metrics-collector" ] && [ "$_usr" = "metrics" ] && [ "$_ver" = "1.4.2" ]; then
    c3_pass=true
    c3_msg="http://127.0.0.1:9108/health returned healthy JSON for metrics-collector v1.4.2 as user metrics."
    score=$((score + 25))
  fi
fi

# Check 4 (25 pts): Real PID 1 systemd crash-recovery resilience
c4_pass=false
c4_msg="Service did not automatically recover after simulated process crash."
if [ "$c1_pass" = "true" ] && [ "$c3_pass" = "true" ] && [ -n "$_main_pid" ] && [ "$_main_pid" -gt 0 ] 2>/dev/null; then
  kill -9 "$_main_pid" 2>/dev/null || true
  _i=0
  _recovered=false
  while [ "$_i" -lt 16 ]; do
    sleep 0.5
    _new_active=$(systemctl is-active "$UNIT" 2>/dev/null || true)
    _new_pid=$(systemctl show -p MainPID --value "$UNIT" 2>/dev/null || echo "0")
    if [ "$_new_active" = "active" ] && [ -n "$_new_pid" ] && [ "$_new_pid" -gt 0 ] 2>/dev/null && [ "$_new_pid" != "$_main_pid" ]; then
      _post_health=$(curl -fsS --max-time 2 http://127.0.0.1:9108/health 2>/dev/null || true)
      _post_st=$(printf '%s' "$_post_health" | jq -r '.status // empty' 2>/dev/null || true)
      if [ "$_post_st" = "ok" ]; then
        _recovered=true
        break
      fi
    fi
    _i=$((_i + 1))
  done
  if [ "$_recovered" = "true" ]; then
    c4_pass=true
    c4_msg="systemd automatically restarted metrics-collector.service with a new PID and restored /health."
    score=$((score + 25))
  else
    c4_msg="metrics-collector.service failed to restart cleanly within 8s after SIGKILL."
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

printf '{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"Service active, enabled, and reloaded","passed":%s,"weight":25,"message":"%s"},{"name":"Effective systemd unit properties","passed":%s,"weight":25,"message":"%s"},{"name":"Live HTTP /health endpoint","passed":%s,"weight":25,"message":"%s"},{"name":"Crash-recovery restart resilience","passed":%s,"weight":25,"message":"%s"}]}\n' \
  "$overall" "$score" "$max_score" \
  "$c1_pass" "$c1_msg_esc" \
  "$c2_pass" "$c2_msg_esc" \
  "$c3_pass" "$c3_msg_esc" \
  "$c4_pass" "$c4_msg_esc"

if [ "$overall" = "true" ]; then
  exit 0
fi
exit 1
