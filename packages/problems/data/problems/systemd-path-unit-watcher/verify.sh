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
PATH_FILE="/etc/systemd/system/app-router-reload.path"
SVC_FILE="/etc/systemd/system/app-router-reload.service"
PATH_UNIT="app-router-reload.path"
SVC_UNIT="app-router-reload.service"
ROUTER_UNIT="app-router.service"
ROUTES_CONF="/etc/app-router/routes.conf"

# Check 1 (25 pts): Path & reload service units exist, oneshot, reloaded, and verify cleanly
c1_pass=false
c1_msg="Path or reload service unit file is missing."
if [ -f "$PATH_FILE" ] && [ -f "$SVC_FILE" ]; then
  _svc_type=$(systemctl show -p Type --value "$SVC_UNIT" 2>/dev/null || true)
  _rel_path=$(systemctl show -p NeedDaemonReload --value "$PATH_UNIT" 2>/dev/null || true)
  _rel_svc=$(systemctl show -p NeedDaemonReload --value "$SVC_UNIT" 2>/dev/null || true)
  if [ "$_rel_path" != "no" ] || [ "$_rel_svc" != "no" ]; then
    c1_msg="Systemd daemon-reload required (NeedDaemonReload path=${_rel_path:-unknown}, service=${_rel_svc:-unknown})."
  elif [ "$_svc_type" != "oneshot" ]; then
    c1_msg="app-router-reload.service must have Type=oneshot (got Type=${_svc_type:-unknown})."
  elif systemd-analyze verify "$PATH_FILE" "$SVC_FILE" >/dev/null 2>&1; then
    c1_pass=true
    c1_msg="app-router-reload.path and app-router-reload.service (Type=oneshot) passed systemd-analyze verify."
    score=$((score + 25))
  else
    c1_msg="systemd-analyze verify failed on app-router-reload.path / app-router-reload.service."
  fi
fi

# Check 2 (25 pts): Path unit enabled, active, watching PathModified=/etc/app-router/routes.conf
c2_pass=false
c2_msg="app-router-reload.path is not enabled, active, and watching PathModified=/etc/app-router/routes.conf."
_p_en=$(systemctl is-enabled "$PATH_UNIT" 2>/dev/null || true)
_p_act=$(systemctl is-active "$PATH_UNIT" 2>/dev/null || true)
_r_act=$(systemctl is-active "$ROUTER_UNIT" 2>/dev/null || true)
_paths=$(systemctl show -p Paths --value "$PATH_UNIT" 2>/dev/null || true)

_bad=""
[ "$_p_en" = "enabled" ] || _bad="${_bad} path_enabled=${_p_en:-unknown}"
[ "$_p_act" = "active" ] || _bad="${_bad} path_active=${_p_act:-unknown}"
[ "$_r_act" = "active" ] || _bad="${_bad} router_active=${_r_act:-unknown}"
printf '%s\n' "$_paths" | grep -Eq '(/etc/app-router/routes\.conf[[:space:]]+\(PathModified\)|PathModified[[:space:]]+/etc/app-router/routes\.conf)' || _bad="${_bad} Paths=${_paths:-none}"

if [ -z "$_bad" ]; then
  c2_pass=true
  c2_msg="app-router-reload.path is enabled and active with PathModified=/etc/app-router/routes.conf; app-router.service is active."
  score=$((score + 25))
else
  c2_msg="Path watcher state mismatch:${_bad}."
fi

# Check 3 (25 pts): Writing a unique route marker triggers automatic graceful reload
c3_pass=false
c3_msg="Modifying /etc/app-router/routes.conf did not automatically reload app-router routes."
_backup=""
_canary_key="/verify-canary-$$"
_canary_val="10.99.0.1:9599"

if [ "$c2_pass" = "true" ] && [ -f "$ROUTES_CONF" ]; then
  _pid_before=$(systemctl show -p MainPID --value "$ROUTER_UNIT" 2>/dev/null || echo "0")
  _pre_json=$(curl -fsS --max-time 2 http://127.0.0.1:9500/routes 2>/dev/null || true)
  _rc_before=$(printf '%s' "$_pre_json" | jq -r '.reload_count // 0' 2>/dev/null || echo "0")

  _backup="/tmp/.routes.conf.verify.$$"
  cp "$ROUTES_CONF" "$_backup" 2>/dev/null || true

  printf '\n%s=%s\n' "$_canary_key" "$_canary_val" >> "$ROUTES_CONF"

  _reloaded=false
  _i=0
  while [ "$_i" -lt 24 ]; do
    sleep 0.25
    _post_json=$(curl -fsS --max-time 2 http://127.0.0.1:9500/routes 2>/dev/null || true)
    if [ -n "$_post_json" ]; then
      _got_val=$(printf '%s' "$_post_json" | jq -r --arg k "$_canary_key" '.routes[$k] // empty' 2>/dev/null || true)
      _rc_after=$(printf '%s' "$_post_json" | jq -r '.reload_count // 0' 2>/dev/null || echo "0")
      if [ "$_got_val" = "$_canary_val" ] && [ "$_rc_after" -gt "$_rc_before" ] 2>/dev/null; then
        _reloaded=true
        break
      fi
    fi
    _i=$((_i + 1))
  done

  _pid_after=$(systemctl show -p MainPID --value "$ROUTER_UNIT" 2>/dev/null || echo "0")
  if [ "$_reloaded" = "true" ] && [ "$_pid_after" = "$_pid_before" ]; then
    c3_pass=true
    c3_msg="systemd automatically triggered graceful reload (PID ${_pid_after} preserved, reload_count ${_rc_before}->${_rc_after}) and /routes served ${_canary_key}."
    score=$((score + 25))
  elif [ "$_reloaded" = "true" ]; then
    c3_msg="Routes updated, but app-router MainPID changed (${_pid_before} -> ${_pid_after}) instead of graceful SIGHUP reload."
  else
    c3_msg="Route ${_canary_key} did not appear on http://127.0.0.1:9500/routes within 6s of editing ${ROUTES_CONF}."
  fi
fi

# Check 4 (25 pts): journald logged automatic app-router-reload.service execution
c4_pass=false
c4_msg="journalctl -u app-router-reload.service did not log an automatic reload."
if [ "$c3_pass" = "true" ]; then
  _journal_ok=false
  _j=0
  while [ "$_j" -lt 12 ]; do
    if journalctl -u "$SVC_UNIT" --no-pager 2>/dev/null | grep -q 'reload-router: reloaded app-router\.service'; then
      _journal_ok=true
      break
    fi
    sleep 0.2
    _j=$((_j + 1))
  done
  if [ "$_journal_ok" = "true" ]; then
    c4_pass=true
    c4_msg="journalctl -u app-router-reload.service confirmed automatic reload execution."
    score=$((score + 25))
  fi
fi

# Restore original routes.conf cleanly so repeated evaluations stay idempotent
if [ -n "$_backup" ] && [ -f "$_backup" ]; then
  cat "$_backup" > "$ROUTES_CONF" 2>/dev/null || true
  rm -f "$_backup" 2>/dev/null || true
fi

overall=false
if [ "$score" -eq "$max_score" ]; then
  overall=true
fi

c1_msg_esc=$(json_escape "$c1_msg")
c2_msg_esc=$(json_escape "$c2_msg")
c3_msg_esc=$(json_escape "$c3_msg")
c4_msg_esc=$(json_escape "$c4_msg")

printf '{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"Path & oneshot service units valid","passed":%s,"weight":25,"message":"%s"},{"name":"Path unit enabled, active, and watching routes.conf","passed":%s,"weight":25,"message":"%s"},{"name":"Automatic graceful reload on config modification","passed":%s,"weight":25,"message":"%s"},{"name":"Journald logged automatic reload execution","passed":%s,"weight":25,"message":"%s"}]}\n' \
  "$overall" "$score" "$max_score" \
  "$c1_pass" "$c1_msg_esc" \
  "$c2_pass" "$c2_msg_esc" \
  "$c3_pass" "$c3_msg_esc" \
  "$c4_pass" "$c4_msg_esc"

if [ "$overall" = "true" ]; then
  exit 0
fi
exit 1
