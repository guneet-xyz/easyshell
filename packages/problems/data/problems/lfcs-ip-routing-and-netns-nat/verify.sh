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

# Check 1 (25 pts): net.ipv4.ip_forward=1 live AND persisted in /etc/sysctl.d/99-router.conf
c1_pass=false
c1_msg="IPv4 forwarding is not enabled live or not persisted in /etc/sysctl.d/99-router.conf."
_live_fwd=$(cat /proc/sys/net/ipv4/ip_forward 2>/dev/null | tr -d '[:space:]' || true)
_conf_fwd=false
if [ -f /etc/sysctl.d/99-router.conf ] && grep -qE '^[[:space:]]*net\.ipv4\.ip_forward[[:space:]]*=[[:space:]]*1([[:space:]]*(#.*)?)?$' /etc/sysctl.d/99-router.conf 2>/dev/null; then
  _conf_fwd=true
fi
if [ "$_live_fwd" = "1" ] && [ "$_conf_fwd" = "true" ]; then
  c1_pass=true
  c1_msg="net.ipv4.ip_forward=1 active live and persisted in /etc/sysctl.d/99-router.conf."
  score=$((score + 25))
else
  c1_msg="IPv4 forwarding check failed: live=${_live_fwd:-unset}, sysctl_d_persisted=${_conf_fwd}."
fi

# Check 2 (25 pts): Default route added in lan namespace via 10.72.1.1
c2_pass=false
c2_msg="Missing default route via 10.72.1.1 in the lan network namespace."
_lan_route=$(ip -n lan route show default 2>/dev/null || true)
if printf '%s\n' "$_lan_route" | grep -qE 'default[[:space:]]+via[[:space:]]+10\.72\.1\.1'; then
  c2_pass=true
  c2_msg="lan namespace default route configured via 10.72.1.1."
  score=$((score + 25))
else
  c2_msg="Expected default route via 10.72.1.1 in lan; got: ${_lan_route:-none}."
fi

# Check 3 (25 pts): nftables postrouting MASQUERADE NAT configured on veth-wan (live & persisted)
c3_pass=false
c3_msg="nftables MASQUERADE NAT rule on veth-wan is missing or not persisted."
_nft_live=$(nft list ruleset 2>/dev/null || true)
_has_live_masq=false
if printf '%s\n' "$_nft_live" | grep -qE 'type nat hook postrouting' && printf '%s\n' "$_nft_live" | grep -qE 'oif(name)?[[:space:]]+"veth-wan".*masquerade'; then
  _has_live_masq=true
fi
_nft_conf_ok=false
if [ -f /etc/nftables.conf ] && nft -c -f /etc/nftables.conf >/dev/null 2>&1 && grep -qE 'masquerade' /etc/nftables.conf 2>/dev/null; then
  _nft_conf_ok=true
fi
_nft_enabled=$(systemctl is-enabled nftables 2>/dev/null || true)
if [ "$_has_live_masq" = "true" ] && [ "$_nft_conf_ok" = "true" ] && [ "$_nft_enabled" = "enabled" ]; then
  c3_pass=true
  c3_msg="nftables postrouting MASQUERADE on veth-wan loaded live, valid in /etc/nftables.conf, and enabled."
  score=$((score + 25))
else
  c3_msg="NAT ruleset check failed: live_masq=${_has_live_masq}, conf_valid=${_nft_conf_ok}, enabled=${_nft_enabled:-unknown}."
fi

# Check 4 (25 pts): Live HTTP request from lan to wan (10.72.2.2:8080/whoami) reports NATted IP 10.72.2.1
c4_pass=false
c4_msg="HTTP request from lan to http://10.72.2.2:8080/whoami failed or did not report NATted source IP 10.72.2.1."
_whoami=$(timeout 4 ip netns exec lan curl -fsS --max-time 3 http://10.72.2.2:8080/whoami 2>/dev/null | tr -d '\r\n' || true)
if [ "$_whoami" = "client_ip=10.72.2.1" ]; then
  c4_pass=true
  c4_msg="Live lan -> wan HTTP probe succeeded and reported NATted source IP (client_ip=10.72.2.1)."
  score=$((score + 25))
else
  c4_msg="Expected client_ip=10.72.2.1 from lan curl http://10.72.2.2:8080/whoami; got: ${_whoami:-timeout/error}."
fi

overall=false
if [ "$score" -eq "$max_score" ]; then
  overall=true
fi

c1_msg_esc=$(json_escape "$c1_msg")
c2_msg_esc=$(json_escape "$c2_msg")
c3_msg_esc=$(json_escape "$c3_msg")
c4_msg_esc=$(json_escape "$c4_msg")

printf '{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"net.ipv4.ip_forward=1 live & persisted","passed":%s,"weight":25,"message":"%s"},{"name":"lan default route via 10.72.1.1 configured","passed":%s,"weight":25,"message":"%s"},{"name":"nftables MASQUERADE on veth-wan persisted","passed":%s,"weight":25,"message":"%s"},{"name":"Live lan -> wan /whoami reports 10.72.2.1","passed":%s,"weight":25,"message":"%s"}]}\n' \
  "$overall" "$score" "$max_score" \
  "$c1_pass" "$c1_msg_esc" \
  "$c2_pass" "$c2_msg_esc" \
  "$c3_pass" "$c3_msg_esc" \
  "$c4_pass" "$c4_msg_esc"

if [ "$overall" = "true" ]; then
  exit 0
fi
exit 1
