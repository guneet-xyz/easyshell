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

_cfg="/etc/netplan/01-static.yaml"

# Check 1 (25 pts): /etc/netplan/01-static.yaml exists, mode 0600, valid Netplan YAML with networkd renderer
c1_pass=false
c1_msg="/etc/netplan/01-static.yaml is missing, has wrong permissions (need 0600), or failed netplan generate."
_mode=""
if [ -f "$_cfg" ]; then
  _mode=$(stat -c '%a' "$_cfg" 2>/dev/null || true)
fi
_has_renderer=false
if [ -f "$_cfg" ] && grep -qE '^[[:space:]]*renderer:[[:space:]]*networkd([[:space:]]*(#.*)?)?$' "$_cfg" 2>/dev/null; then
  _has_renderer=true
fi
_gen_rc=1
if [ -f "$_cfg" ]; then
  _tmp_np="/tmp/.easyshell-np-verify-$$"
  mkdir -p "${_tmp_np}/etc/netplan"
  cp "$_cfg" "${_tmp_np}/etc/netplan/01-static.yaml"
  chmod 0600 "${_tmp_np}/etc/netplan/01-static.yaml"
  /usr/libexec/netplan/generate --root-dir "$_tmp_np" >/dev/null 2>&1
  _gen_rc=$?
  rm -rf "$_tmp_np"
fi
if [ -f "$_cfg" ] && [ "$_mode" = "600" ] && [ "$_has_renderer" = "true" ] && [ "$_gen_rc" -eq 0 ]; then
  c1_pass=true
  c1_msg="/etc/netplan/01-static.yaml (mode 0600, renderer: networkd) validated cleanly with netplan generate."
  score=$((score + 25))
else
  c1_msg="Netplan file check failed: exists=$([ -f "$_cfg" ] && echo true || echo false), mode=${_mode:-none}, renderer_networkd=${_has_renderer}, generate_rc=${_gen_rc}."
fi

# Check 2 (25 pts): systemd-networkd active and generated unit defines address, route, and DNS
c2_pass=false
c2_msg="systemd-networkd is not active or generated /run/systemd/network/10-netplan-veth-srv.network is incomplete."
_netd_state=$(systemctl is-active systemd-networkd 2>/dev/null || true)
_gen_unit="/run/systemd/network/10-netplan-veth-srv.network"
_u_addr=false
_u_dns=false
_u_route=false
if [ -f "$_gen_unit" ]; then
  grep -qE '^Address=10\.73\.0\.2/24$' "$_gen_unit" 2>/dev/null && _u_addr=true
  grep -qE '^DNS=10\.73\.0\.10$' "$_gen_unit" 2>/dev/null && _u_dns=true
  grep -qE '^Destination=10\.73\.99\.0/24$' "$_gen_unit" 2>/dev/null && grep -qE '^Gateway=10\.73\.0\.10$' "$_gen_unit" 2>/dev/null && _u_route=true
fi
if [ "$_netd_state" = "active" ] && [ "$_u_addr" = "true" ] && [ "$_u_dns" = "true" ] && [ "$_u_route" = "true" ]; then
  c2_pass=true
  c2_msg="systemd-networkd is active and 10-netplan-veth-srv.network configures IP, route, and DNS."
  score=$((score + 25))
else
  c2_msg="networkd/unit mismatch: active=${_netd_state:-inactive}, addr=${_u_addr}, dns=${_u_dns}, route=${_u_route}."
fi

# Check 3 (25 pts): Live veth-srv IPv4 address (10.73.0.2/24) and route (10.73.99.0/24 via 10.73.0.10)
c3_pass=false
c3_msg="Live interface veth-srv is missing 10.73.0.2/24 or static route 10.73.99.0/24 via 10.73.0.10."
_live_addr=$(ip -4 -br addr show veth-srv 2>/dev/null || true)
_live_route=$(ip route show 10.73.99.0/24 2>/dev/null || true)
_addr_ok=false
_route_ok=false
if printf '%s\n' "$_live_addr" | grep -q '10\.73\.0\.2/24'; then
  _addr_ok=true
fi
if printf '%s\n' "$_live_route" | grep -qE '10\.73\.99\.0/24[[:space:]]+via[[:space:]]+10\.73\.0\.10'; then
  _route_ok=true
fi
if [ "$_addr_ok" = "true" ] && [ "$_route_ok" = "true" ]; then
  c3_pass=true
  c3_msg="Live veth-srv has 10.73.0.2/24 and route 10.73.99.0/24 via 10.73.0.10."
  score=$((score + 25))
else
  c3_msg="Live IP/route check failed: addr=${_live_addr:-none}, route=${_live_route:-none}."
fi

# Check 4 (25 pts): Live ICMP reachability to peer 10.73.0.10 and routed target 10.73.99.1
c4_pass=false
c4_msg="Ping to peer 10.73.0.10 or routed target 10.73.99.1 failed."
_p_peer=false
_p_net=false
if ping -c 1 -W 2 10.73.0.10 >/dev/null 2>&1; then
  _p_peer=true
fi
if ping -c 1 -W 2 10.73.99.1 >/dev/null 2>&1; then
  _p_net=true
fi
if [ "$_p_peer" = "true" ] && [ "$_p_net" = "true" ]; then
  c4_pass=true
  c4_msg="Live ping succeeded to both 10.73.0.10 and routed subnet target 10.73.99.1."
  score=$((score + 25))
else
  c4_msg="Live ping check failed: ping_10.73.0.10=${_p_peer}, ping_10.73.99.1=${_p_net}."
fi

overall=false
if [ "$score" -eq "$max_score" ]; then
  overall=true
fi

c1_msg_esc=$(json_escape "$c1_msg")
c2_msg_esc=$(json_escape "$c2_msg")
c3_msg_esc=$(json_escape "$c3_msg")
c4_msg_esc=$(json_escape "$c4_msg")

printf '{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"/etc/netplan/01-static.yaml (0600) valid","passed":%s,"weight":25,"message":"%s"},{"name":"systemd-networkd active & unit generated","passed":%s,"weight":25,"message":"%s"},{"name":"Live veth-srv IP & static route applied","passed":%s,"weight":25,"message":"%s"},{"name":"Live ping to 10.73.0.10 & 10.73.99.1","passed":%s,"weight":25,"message":"%s"}]}\n' \
  "$overall" "$score" "$max_score" \
  "$c1_pass" "$c1_msg_esc" \
  "$c2_pass" "$c2_msg_esc" \
  "$c3_pass" "$c3_msg_esc" \
  "$c4_pass" "$c4_msg_esc"

if [ "$overall" = "true" ]; then
  exit 0
fi
exit 1
