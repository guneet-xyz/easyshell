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
SOCK_FILE="/etc/systemd/system/echo-healthd.socket"
SVC_FILE="/etc/systemd/system/echo-healthd.service"
SOCK="echo-healthd.socket"
SVC="echo-healthd.service"

# Check 1 (25 pts): Socket & service unit files exist, reloaded, and pass systemd-analyze verify
c1_pass=false
c1_msg="Socket or service unit file is missing."
if [ -f "$SOCK_FILE" ] && [ -f "$SVC_FILE" ]; then
  _reload_sock=$(systemctl show -p NeedDaemonReload --value "$SOCK" 2>/dev/null || true)
  _reload_svc=$(systemctl show -p NeedDaemonReload --value "$SVC" 2>/dev/null || true)
  if [ "$_reload_sock" != "no" ] || [ "$_reload_svc" != "no" ]; then
    c1_msg="Systemd daemon-reload required (NeedDaemonReload socket=${_reload_sock:-unknown}, service=${_reload_svc:-unknown})."
  elif systemd-analyze verify "$SOCK_FILE" "$SVC_FILE" >/dev/null 2>&1; then
    c1_pass=true
    c1_msg="echo-healthd.socket and echo-healthd.service exist, are reloaded, and passed systemd-analyze verify."
    score=$((score + 25))
  else
    c1_msg="systemd-analyze verify failed on echo-healthd.socket / echo-healthd.service."
  fi
fi

# Check 2 (25 pts): Only the .socket unit is enabled & active with ListenStream=127.0.0.1:9300 and Accept=no
c2_pass=false
c2_msg="echo-healthd.socket is not properly enabled, active, and configured."
_sock_enabled=$(systemctl is-enabled "$SOCK" 2>/dev/null || true)
_sock_active=$(systemctl is-active "$SOCK" 2>/dev/null || true)
_svc_enabled=$(systemctl is-enabled "$SVC" 2>/dev/null || true)
_listen=$(systemctl show -p Listen --value "$SOCK" 2>/dev/null || true)
_accept=$(systemctl show -p Accept --value "$SOCK" 2>/dev/null || true)

_bad=""
[ "$_sock_enabled" = "enabled" ] || _bad="${_bad} socket_enabled=${_sock_enabled:-unknown}"
[ "$_sock_active" = "active" ] || _bad="${_bad} socket_active=${_sock_active:-unknown}"
[ "$_svc_enabled" != "enabled" ] || _bad="${_bad} service_should_not_be_enabled"
printf '%s\n' "$_listen" | grep -q '127\.0\.0\.1:9300' || _bad="${_bad} Listen=${_listen:-none}"
[ "$_accept" = "no" ] || _bad="${_bad} Accept=${_accept:-unknown}"

if [ -z "$_bad" ]; then
  c2_pass=true
  c2_msg="echo-healthd.socket is enabled and active on 127.0.0.1:9300 (Accept=no); echo-healthd.service is not eagerly enabled."
  score=$((score + 25))
else
  c2_msg="Socket unit check failed:${_bad}."
fi

# Check 3 (25 pts): True on-demand activation after stopping echo-healthd.service
c3_pass=false
c3_msg="On-demand socket activation test failed."
_ondemand_resp=""
if [ "$c2_pass" = "true" ]; then
  systemctl stop "$SVC" >/dev/null 2>&1 || true
  _w=0
  while [ "$_w" -lt 20 ]; do
    _st_stopped=$(systemctl is-active "$SVC" 2>/dev/null || true)
    if [ "$_st_stopped" != "active" ] && [ "$_st_stopped" != "deactivating" ]; then
      break
    fi
    sleep 0.1
    _w=$((_w + 1))
  done

  _svc_before=$(systemctl is-active "$SVC" 2>/dev/null || true)
  _sock_still=$(systemctl is-active "$SOCK" 2>/dev/null || true)

  if [ "$_svc_before" != "inactive" ]; then
    c3_msg="Could not stop echo-healthd.service before on-demand test (state=${_svc_before:-unknown})."
  elif [ "$_sock_still" != "active" ]; then
    c3_msg="echo-healthd.socket did not remain active after stopping service (state=${_sock_still:-unknown})."
  else
    _ondemand_resp=$(curl -fsS --max-time 5 http://127.0.0.1:9300/health 2>/dev/null || true)
    if [ -n "$_ondemand_resp" ]; then
      _st=$(printf '%s' "$_ondemand_resp" | jq -r '.status // empty' 2>/dev/null || true)
      _svc_name=$(printf '%s' "$_ondemand_resp" | jq -r '.service // empty' 2>/dev/null || true)
      _sa=$(printf '%s' "$_ondemand_resp" | jq -r '.socket_activated // false' 2>/dev/null || true)
      _fds=$(printf '%s' "$_ondemand_resp" | jq -r '.listen_fds // 0' 2>/dev/null || echo "0")
      if [ "$_st" = "ok" ] && [ "$_svc_name" = "echo-healthd" ] && [ "$_sa" = "true" ] && [ "$_fds" -ge 1 ] 2>/dev/null; then
        c3_pass=true
        c3_msg="Connecting to 127.0.0.1:9300 woke echo-healthd on demand and returned HTTP 200 socket-activated JSON."
        score=$((score + 25))
      else
        c3_msg="Unexpected /health payload: status=${_st:-none}, service=${_svc_name:-none}, socket_activated=${_sa:-false}, listen_fds=${_fds}."
      fi
    else
      c3_msg="curl http://127.0.0.1:9300/health failed after stopping echo-healthd.service."
    fi
  fi
fi

# Check 4 (25 pts): echo-healthd.service became active automatically with Requires=echo-healthd.socket
c4_pass=false
c4_msg="echo-healthd.service is not active after on-demand connection or missing Requires=echo-healthd.socket."
if [ "$c3_pass" = "true" ]; then
  _svc_after=$(systemctl is-active "$SVC" 2>/dev/null || true)
  _main_pid=$(systemctl show -p MainPID --value "$SVC" 2>/dev/null || echo "0")
  _requires=$(systemctl show -p Requires --value "$SVC" 2>/dev/null || true)
  _req_ok=false
  if printf '%s\n' "$_requires" | grep -Eq '(^|[[:space:]])echo-healthd\.socket([[:space:]]|$)'; then
    _req_ok=true
  fi
  if [ "$_svc_after" = "active" ] && [ -n "$_main_pid" ] && [ "$_main_pid" -gt 0 ] 2>/dev/null && [ "$_req_ok" = "true" ]; then
    c4_pass=true
    c4_msg="echo-healthd.service transitioned to active automatically (MainPID=${_main_pid}) with Requires=echo-healthd.socket."
    score=$((score + 25))
  else
    c4_msg="Post-activation state mismatch: active=${_svc_after:-unknown}, MainPID=${_main_pid:-0}, requires_socket=${_req_ok}."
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

printf '{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"Unit files valid and reloaded","passed":%s,"weight":25,"message":"%s"},{"name":"Socket enabled, active, and configured","passed":%s,"weight":25,"message":"%s"},{"name":"On-demand activation on client connect","passed":%s,"weight":25,"message":"%s"},{"name":"Service active with socket dependency","passed":%s,"weight":25,"message":"%s"}]}\n' \
  "$overall" "$score" "$max_score" \
  "$c1_pass" "$c1_msg_esc" \
  "$c2_pass" "$c2_msg_esc" \
  "$c3_pass" "$c3_msg_esc" \
  "$c4_pass" "$c4_msg_esc"

if [ "$overall" = "true" ]; then
  exit 0
fi
exit 1
