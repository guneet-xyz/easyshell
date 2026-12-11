#!/bin/sh
set -u

score=0
max_score=100

CONF="/etc/inventory/daemon.conf"
LOCK="/run/inventory/daemon.lock"
LOG_DIR="/var/log/inventory"
LOG_FILE="/var/log/inventory/daemon.log"
HELPER="/usr/local/lib/inventory/preflight-check.sh"

# Check 1 (25 pts): all 4 defects repaired (PORT=18080, helper executable, log dir owned by invsvc, stale lock cleared)
c1_pass=false
c1_err=""
if [ ! -f "$CONF" ] || ! grep -Eq '^[[:space:]]*PORT=18080[[:space:]]*$' "$CONF"; then
  c1_err="${c1_err} PORT=18080 missing in daemon.conf;"
fi
if ! su -s /bin/sh invsvc -c "test -x '$HELPER'" >/dev/null 2>&1; then
  c1_err="${c1_err} $HELPER is not executable by invsvc;"
fi
_log_dir_owner=$(stat -c '%U' "$LOG_DIR" 2>/dev/null || true)
_log_file_owner=$(stat -c '%U' "$LOG_FILE" 2>/dev/null || true)
if [ "$_log_dir_owner" != "invsvc" ] || [ "$_log_file_owner" != "invsvc" ]; then
  c1_err="${c1_err} $LOG_DIR and $LOG_FILE must be owned by invsvc;"
fi
if [ -f "$LOCK" ] && [ "$(tr -d ' \r\n' < "$LOCK" 2>/dev/null || true)" = "99991" ]; then
  c1_err="${c1_err} stale lockfile $LOCK (PID 99991) was not removed;"
fi
if [ -z "$c1_err" ]; then
  c1_pass=true
  c1_msg="All four defects (config port, helper executable bit, log ownership, stale lockfile) are repaired."
  score=$((score + 25))
else
  c1_msg="Unresolved defect(s):${c1_err}"
fi

# Check 2 (25 pts): inventory-daemon process is running as user invsvc and lockfile holds its live PID
c2_pass=false
c2_msg="Process /usr/local/bin/inventory-daemon is not running."
_daemon_line=$(ps -eo pid=,user=,comm=,args= 2>/dev/null | awk '($3 == "python3" || $3 ~ /^inventory-daem/) && /\/usr\/local\/bin\/inventory-daemon/ && !/awk/ {print $1, $2; exit}')
_daemon_pid=$(printf '%s\n' "$_daemon_line" | awk '{print $1}')
_daemon_user=$(printf '%s\n' "$_daemon_line" | awk '{print $2}')
if [ -n "$_daemon_pid" ]; then
  if [ "$_daemon_user" != "invsvc" ]; then
    c2_msg="inventory-daemon is running as '${_daemon_user}', expected user 'invsvc'."
  elif [ ! -f "$LOCK" ]; then
    c2_msg="inventory-daemon is running as invsvc, but lockfile $LOCK is missing."
  else
    _lock_pid=$(tr -d ' \r\n' < "$LOCK" 2>/dev/null || true)
    if [ "$_lock_pid" = "$_daemon_pid" ]; then
      c2_pass=true
      c2_msg="inventory-daemon is running cleanly as invsvc (PID ${_daemon_pid}) with matching lockfile."
      score=$((score + 25))
    else
      c2_msg="Lockfile $LOCK contains '${_lock_pid}', expected live daemon PID '${_daemon_pid}'."
    fi
  fi
fi

# Check 3 (25 pts): daemon is listening on 127.0.0.1:18080 and wrote startup entry to daemon.log
c3_pass=false
c3_msg="No daemon listening on 127.0.0.1:18080."
if ss -tln 2>/dev/null | grep -Eq '127\.0\.0\.1:18080[[:space:]]'; then
  if [ -f "$LOG_FILE" ] && grep -Eq 'inventory-daemon started .*listen=127\.0\.0\.1:18080' "$LOG_FILE"; then
    c3_pass=true
    c3_msg="inventory-daemon is listening on 127.0.0.1:18080 and recorded startup in /var/log/inventory/daemon.log."
    score=$((score + 25))
  else
    c3_msg="Port 127.0.0.1:18080 is listening, but /var/log/inventory/daemon.log lacks the inventory-daemon startup entry."
  fi
fi

# Check 4 (25 pts): http://127.0.0.1:18080/health returns HTTP 200 with {"status":"ok"}
c4_pass=false
c4_msg="GET http://127.0.0.1:18080/health is unreachable."
_code=$(curl -sS --max-time 5 -o /dev/null -w '%{http_code}' http://127.0.0.1:18080/health 2>/dev/null || true)
if [ "$_code" = "200" ]; then
  _body=$(curl -fsS --max-time 5 http://127.0.0.1:18080/health 2>/dev/null || true)
  if printf '%s' "$_body" | jq -e '.status == "ok"' >/dev/null 2>&1; then
    c4_pass=true
    c4_msg="GET http://127.0.0.1:18080/health returned HTTP 200 with JSON status ok."
    score=$((score + 25))
  else
    c4_msg="GET http://127.0.0.1:18080/health returned HTTP 200, but JSON body did not have status ok."
  fi
elif [ -n "$_code" ] && [ "$_code" != "000" ]; then
  c4_msg="GET http://127.0.0.1:18080/health returned HTTP ${_code} instead of 200."
fi

overall=false
if [ "$score" -eq "$max_score" ]; then
  overall=true
fi

printf '{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"All 4 daemon defects repaired","passed":%s,"weight":25,"message":"%s"},{"name":"inventory-daemon running as invsvc","passed":%s,"weight":25,"message":"%s"},{"name":"Listening on 127.0.0.1:18080 and logging","passed":%s,"weight":25,"message":"%s"},{"name":"Health endpoint returns 200 ok JSON","passed":%s,"weight":25,"message":"%s"}]}\n' \
  "$overall" "$score" "$max_score" \
  "$c1_pass" "$c1_msg" \
  "$c2_pass" "$c2_msg" \
  "$c3_pass" "$c3_msg" \
  "$c4_pass" "$c4_msg"

if [ "$overall" = "true" ]; then
  exit 0
fi
exit 1
