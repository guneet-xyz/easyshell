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

# Check 1 (25 pts): telemetry-api.service active and bound to 0.0.0.0:8888 (or 10.74.0.1:8888 / *:8888)
c1_pass=false
c1_msg="telemetry-api.service is not active or is still bound only to 127.0.0.1:8888."
_svc_active=$(systemctl is-active telemetry-api.service 2>/dev/null || true)
_listen_line=$(ss -tln 2>/dev/null | awk '$4 ~ /:8888$/ { print $4 }' || true)
_bind_ok=false
if printf '%s\n' "$_listen_line" | grep -qE '^(0\.0\.0\.0|\*|10\.74\.0\.1|\[::\]):8888$'; then
  _bind_ok=true
fi
if [ "$_svc_active" = "active" ] && [ "$_bind_ok" = "true" ]; then
  c1_pass=true
  c1_msg="telemetry-api.service is active and listening on ${_listen_line}."
  score=$((score + 25))
else
  c1_msg="Socket bind check failed: service=${_svc_active:-inactive}, listen=${_listen_line:-none}."
fi

# Check 2 (25 pts): Blocking nftables drop rule for port 8888 on veth-mon removed
c2_pass=false
c2_msg="An nftables rule is still blocking TCP port 8888 on veth-mon."
_nft_rules=$(nft list ruleset 2>/dev/null || true)
if ! printf '%s\n' "$_nft_rules" | grep -qE 'tcp dport 8888[[:space:]]+(drop|reject)'; then
  c2_pass=true
  c2_msg="No nftables drop/reject rule blocking TCP port 8888."
  score=$((score + 25))
else
  c2_msg="Blocking nftables rule for tcp dport 8888 is still present."
fi

# Check 3 (25 pts): Live HTTP probe from probe namespace to http://10.74.0.1:8888/health succeeds
c3_pass=false
c3_msg="Live HTTP probe from probe namespace to http://10.74.0.1:8888/health failed."
_health=$(timeout 4 ip netns exec probe curl -fsS --max-time 3 http://10.74.0.1:8888/health 2>/dev/null | tr -d '\r\n' || true)
_status=$(printf '%s' "$_health" | jq -r '.status // empty' 2>/dev/null || true)
_service=$(printf '%s' "$_health" | jq -r '.service // empty' 2>/dev/null || true)
if [ "$_status" = "healthy" ] && [ "$_service" = "telemetry-api" ]; then
  c3_pass=true
  c3_msg="Live probe curl http://10.74.0.1:8888/health returned healthy telemetry-api JSON."
  score=$((score + 25))
else
  c3_msg="Probe health check failed: response=${_health:-timeout/error}."
fi

# Check 4 (25 pts): Valid packet capture /var/tmp/fixed.pcap showing live replies from 10.74.0.1:8888
c4_pass=false
c4_msg="/var/tmp/fixed.pcap is missing, invalid, or does not contain reply packets from 10.74.0.1.8888."
_pcap_lines=""
_pcap_rc=1
if [ -s /var/tmp/fixed.pcap ]; then
  _pcap_lines=$(tcpdump -nn -r /var/tmp/fixed.pcap 2>/dev/null || true)
  tcpdump -nn -c 1 -r /var/tmp/fixed.pcap >/dev/null 2>&1
  _pcap_rc=$?
fi
_req_cnt=$(printf '%s\n' "$_pcap_lines" | grep -cE '10\.74\.0\.2\.[0-9]+ > 10\.74\.0\.1\.8888:' || true)
_rep_cnt=$(printf '%s\n' "$_pcap_lines" | grep -cE '10\.74\.0\.1\.8888 > 10\.74\.0\.2\.[0-9]+:' || true)
if [ "$_pcap_rc" -eq 0 ] && [ "${_req_cnt:-0}" -ge 1 ] && [ "${_rep_cnt:-0}" -ge 1 ]; then
  c4_pass=true
  c4_msg="Verified /var/tmp/fixed.pcap contains bidirectional port-8888 traffic (${_req_cnt} req, ${_rep_cnt} reply packets)."
  score=$((score + 25))
else
  c4_msg="Capture check failed: valid_pcap=$([ "$_pcap_rc" -eq 0 ] && echo true || echo false), req_pkts=${_req_cnt:-0}, reply_pkts=${_rep_cnt:-0}."
fi

overall=false
if [ "$score" -eq "$max_score" ]; then
  overall=true
fi

c1_msg_esc=$(json_escape "$c1_msg")
c2_msg_esc=$(json_escape "$c2_msg")
c3_msg_esc=$(json_escape "$c3_msg")
c4_msg_esc=$(json_escape "$c4_msg")

printf '{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"telemetry-api bound to reachable address","passed":%s,"weight":25,"message":"%s"},{"name":"Blocking nftables drop rule removed","passed":%s,"weight":25,"message":"%s"},{"name":"Live probe curl /health returns healthy","passed":%s,"weight":25,"message":"%s"},{"name":"Valid /var/tmp/fixed.pcap with live replies","passed":%s,"weight":25,"message":"%s"}]}\n' \
  "$overall" "$score" "$max_score" \
  "$c1_pass" "$c1_msg_esc" \
  "$c2_pass" "$c2_msg_esc" \
  "$c3_pass" "$c3_msg_esc" \
  "$c4_pass" "$c4_msg_esc"

if [ "$overall" = "true" ]; then
  exit 0
fi
exit 1
