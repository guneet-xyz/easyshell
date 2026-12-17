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

# Check 1 (25 pts): /etc/nftables.conf syntax valid & nftables.service enabled
c1_pass=false
c1_msg="/etc/nftables.conf failed nft -c -f check or nftables.service is not enabled."
_nft_chk=1
if [ -f /etc/nftables.conf ]; then
  nft -c -f /etc/nftables.conf >/dev/null 2>&1
  _nft_chk=$?
fi
_nft_enabled=$(systemctl is-enabled nftables 2>/dev/null || true)
_conf_has_filter=false
if [ -f /etc/nftables.conf ] && grep -qE 'table[[:space:]]+inet[[:space:]]+filter' /etc/nftables.conf 2>/dev/null && grep -qE 'policy[[:space:]]+drop' /etc/nftables.conf 2>/dev/null; then
  _conf_has_filter=true
fi
if [ "$_nft_chk" -eq 0 ] && [ "$_nft_enabled" = "enabled" ] && [ "$_conf_has_filter" = "true" ]; then
  c1_pass=true
  c1_msg="/etc/nftables.conf passed nft -c -f with table inet filter (policy drop) and nftables.service is enabled."
  score=$((score + 25))
else
  c1_msg="Persistence check failed: syntax_rc=${_nft_chk}, has_inet_filter=${_conf_has_filter}, systemd_enabled=${_nft_enabled:-unknown}."
fi

# Check 2 (25 pts): Live nftables table inet filter loaded with required input rules
c2_pass=false
c2_msg="Live nftables table inet filter is missing or incomplete."
_live_table=$(nft list table inet filter 2>/dev/null || true)
_has_drop_policy=false
_has_lo=false
_has_ct=false
_has_8080=false
if printf '%s\n' "$_live_table" | grep -qE 'type filter hook input.*policy drop'; then
  _has_drop_policy=true
fi
if printf '%s\n' "$_live_table" | grep -qE 'iif(name)?[[:space:]]+"lo"[[:space:]]+accept'; then
  _has_lo=true
fi
if printf '%s\n' "$_live_table" | grep -qE 'ct state.*(established.*related|related.*established).*accept'; then
  _has_ct=true
fi
if printf '%s\n' "$_live_table" | grep -qE 'tcp dport 8080 accept'; then
  _has_8080=true
fi
if [ "$_has_drop_policy" = "true" ] && [ "$_has_lo" = "true" ] && [ "$_has_ct" = "true" ] && [ "$_has_8080" = "true" ]; then
  c2_pass=true
  c2_msg="Live table inet filter loaded with input policy drop, lo accept, ct established/related, and tcp dport 8080 accept."
  score=$((score + 25))
else
  c2_msg="Live ruleset mismatch: policy_drop=${_has_drop_policy}, lo_accept=${_has_lo}, ct_est_rel=${_has_ct}, allow_8080=${_has_8080}."
fi

# Check 3 (25 pts): Live client probe to 8080 succeeds AND loopback access to 5432 remains functional
c3_pass=false
c3_msg="Client probe to 10.71.0.1:8080 or loopback probe to 127.0.0.1:5432 failed."
_resp_8080=$(timeout 3 ip netns exec client nc -w 2 10.71.0.1 8080 </dev/null 2>/dev/null | tr -d '\r\n' || true)
_resp_lo_5432=$(timeout 3 nc -w 2 127.0.0.1 5432 </dev/null 2>/dev/null | tr -d '\r\n' || true)
if [ "$_resp_8080" = "PUBLIC-8080-OK" ] && [ "$_resp_lo_5432" = "DB-5432-SECRET" ]; then
  c3_pass=true
  c3_msg="Client reached 10.71.0.1:8080 (PUBLIC-8080-OK) and loopback 127.0.0.1:5432 works."
  score=$((score + 25))
else
  c3_msg="Allowed probes failed: client_8080=${_resp_8080:-no-response}, lo_5432=${_resp_lo_5432:-no-response}."
fi

# Check 4 (25 pts): Live client probe to 10.71.0.1:5432 is blocked by nftables
c4_pass=false
c4_msg="Client namespace can still reach 10.71.0.1:5432 or local daemon on 5432 was stopped."
_listen_5432=false
if ss -tln 2>/dev/null | grep -qE ':5432[[:space:]]'; then
  _listen_5432=true
fi
_resp_client_5432=$(timeout 3 ip netns exec client nc -w 2 10.71.0.1 5432 </dev/null 2>/dev/null | tr -d '\r\n' || true)
if [ "$_listen_5432" = "true" ] && [ -z "$_resp_client_5432" ]; then
  c4_pass=true
  c4_msg="Database port 5432 listening locally and confirmed dropped from client namespace (10.71.0.2)."
  score=$((score + 25))
else
  c4_msg="Port 5432 block check failed: listening=${_listen_5432}, client_response=${_resp_client_5432:-none}."
fi

overall=false
if [ "$score" -eq "$max_score" ]; then
  overall=true
fi

c1_msg_esc=$(json_escape "$c1_msg")
c2_msg_esc=$(json_escape "$c2_msg")
c3_msg_esc=$(json_escape "$c3_msg")
c4_msg_esc=$(json_escape "$c4_msg")

printf '{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"/etc/nftables.conf valid & service enabled","passed":%s,"weight":25,"message":"%s"},{"name":"Live table inet filter loaded correctly","passed":%s,"weight":25,"message":"%s"},{"name":"Client reaches 8080 & loopback reaches 5432","passed":%s,"weight":25,"message":"%s"},{"name":"Client probe to 5432 dropped by nftables","passed":%s,"weight":25,"message":"%s"}]}\n' \
  "$overall" "$score" "$max_score" \
  "$c1_pass" "$c1_msg_esc" \
  "$c2_pass" "$c2_msg_esc" \
  "$c3_pass" "$c3_msg_esc" \
  "$c4_pass" "$c4_msg_esc"

if [ "$overall" = "true" ]; then
  exit 0
fi
exit 1
