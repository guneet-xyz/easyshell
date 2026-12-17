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

_ufw_status=$(ufw status verbose 2>/dev/null || true)
_ufw_enabled=$(systemctl is-enabled ufw 2>/dev/null || true)

# Check 1 (25 pts): UFW active, enabled, and default deny incoming
c1_pass=false
c1_msg="UFW is not active, not enabled, or missing default deny incoming policy."
_is_active=false
_is_default_deny=false
if printf '%s\n' "$_ufw_status" | grep -qE '^Status:[[:space:]]+active'; then
  _is_active=true
fi
if printf '%s\n' "$_ufw_status" | grep -qE '^Default:[[:space:]]+deny \(incoming\)'; then
  _is_default_deny=true
fi
if [ "$_is_active" = "true" ] && [ "$_is_default_deny" = "true" ] && [ "$_ufw_enabled" = "enabled" ]; then
  c1_pass=true
  c1_msg="UFW is active, enabled at boot, and set to default deny (incoming)."
  score=$((score + 25))
else
  c1_msg="UFW posture check failed: active=${_is_active}, default_deny_in=${_is_default_deny}, systemd_enabled=${_ufw_enabled:-unknown}."
fi

# Check 2 (25 pts): Explicit UFW rules for 2222/tcp, 8443/tcp from 10.70.0.0/24 and deny 9090/tcp
c2_pass=false
c2_msg="Expected UFW rules for 2222/tcp & 8443/tcp from 10.70.0.0/24 and explicit DENY for 9090/tcp."
_r2222=false
_r8443=false
_r9090=false
if printf '%s\n' "$_ufw_status" | grep -qE '^2222/tcp[[:space:]]+ALLOW IN[[:space:]]+10\.70\.0\.0/24'; then
  _r2222=true
fi
if printf '%s\n' "$_ufw_status" | grep -qE '^8443/tcp[[:space:]]+ALLOW IN[[:space:]]+10\.70\.0\.0/24'; then
  _r8443=true
fi
if printf '%s\n' "$_ufw_status" | grep -qE '^9090/tcp[[:space:]]+DENY IN'; then
  _r9090=true
fi
if [ "$_r2222" = "true" ] && [ "$_r8443" = "true" ] && [ "$_r9090" = "true" ]; then
  c2_pass=true
  c2_msg="UFW rules confirmed: allow 2222/tcp & 8443/tcp from 10.70.0.0/24 and deny 9090/tcp."
  score=$((score + 25))
else
  c2_msg="UFW rules mismatch: allow_2222=${_r2222}, allow_8443=${_r8443}, deny_9090=${_r9090}."
fi

# Check 3 (25 pts): Live TCP probes from peer namespace client to 2222 and 8443 succeed
c3_pass=false
c3_msg="Peer namespace client could not reach 10.70.0.1:2222 and 10.70.0.1:8443."
_resp_2222=$(timeout 3 ip netns exec client nc -w 2 10.70.0.1 2222 </dev/null 2>/dev/null | tr -d '\r\n' || true)
_resp_8443=$(timeout 3 ip netns exec client nc -w 2 10.70.0.1 8443 </dev/null 2>/dev/null | tr -d '\r\n' || true)
if [ "$_resp_2222" = "ADMIN-OK" ] && [ "$_resp_8443" = "HTTPS-OK" ]; then
  c3_pass=true
  c3_msg="Live client namespace probes succeeded on 10.70.0.1:2222 (ADMIN-OK) and 10.70.0.1:8443 (HTTPS-OK)."
  score=$((score + 25))
else
  c3_msg="Allowed port probes failed: port_2222=${_resp_2222:-no-response}, port_8443=${_resp_8443:-no-response}."
fi

# Check 4 (25 pts): Service on 9090 still listening locally, but blocked from peer namespace client
c4_pass=false
c4_msg="Port 9090 is still reachable from client namespace or local listener was stopped."
_listen_9090=false
if ss -tln 2>/dev/null | grep -qE ':9090[[:space:]]'; then
  _listen_9090=true
fi
_resp_9090=$(timeout 3 ip netns exec client nc -w 2 10.70.0.1 9090 </dev/null 2>/dev/null | tr -d '\r\n' || true)
if [ "$_listen_9090" = "true" ] && [ -z "$_resp_9090" ]; then
  c4_pass=true
  c4_msg="Port 9090 listener active locally and confirmed blocked from client namespace (10.70.0.2)."
  score=$((score + 25))
else
  c4_msg="Port 9090 block check failed: listening=${_listen_9090}, client_response=${_resp_9090:-none}."
fi

overall=false
if [ "$score" -eq "$max_score" ]; then
  overall=true
fi

c1_msg_esc=$(json_escape "$c1_msg")
c2_msg_esc=$(json_escape "$c2_msg")
c3_msg_esc=$(json_escape "$c3_msg")
c4_msg_esc=$(json_escape "$c4_msg")

printf '{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"UFW active, enabled & default deny incoming","passed":%s,"weight":25,"message":"%s"},{"name":"UFW rules for 2222, 8443 & 9090 configured","passed":%s,"weight":25,"message":"%s"},{"name":"Live client probes to 2222 & 8443 succeed","passed":%s,"weight":25,"message":"%s"},{"name":"Live client probe to 9090 blocked by firewall","passed":%s,"weight":25,"message":"%s"}]}\n' \
  "$overall" "$score" "$max_score" \
  "$c1_pass" "$c1_msg_esc" \
  "$c2_pass" "$c2_msg_esc" \
  "$c3_pass" "$c3_msg_esc" \
  "$c4_pass" "$c4_msg_esc"

if [ "$overall" = "true" ]; then
  exit 0
fi
exit 1
