#!/bin/sh
set -u

score=0
max_score=100

PCAP=/srv/captures/incident.pcap
REPORT=/srv/captures/report.txt

# Check 1 (25 pts): report.txt exists and incident.pcap is intact
c1_pass=false
c1_msg="/srv/captures/report.txt is missing or empty."
if [ ! -f "$PCAP" ]; then
  c1_msg="/srv/captures/incident.pcap is missing (do not delete the capture file)."
elif [ -s "$REPORT" ]; then
  c1_pass=true
  c1_msg="/srv/captures/report.txt exists and capture file is intact."
  score=$((score + 25))
fi

# Check 2 (25 pts): TOP_SRC_IP=192.0.2.44
c2_pass=false
c2_msg="TOP_SRC_IP is missing or incorrect in /srv/captures/report.txt."
if [ -f "$REPORT" ] && grep -Eq '^TOP_SRC_IP=192\.0\.2\.44$' "$REPORT"; then
  c2_pass=true
  c2_msg="TOP_SRC_IP=192.0.2.44 recorded accurately."
  score=$((score + 25))
fi

# Check 3 (25 pts): TARGET_PORT=8443
c3_pass=false
c3_msg="TARGET_PORT is missing or incorrect in /srv/captures/report.txt."
if [ -f "$REPORT" ] && grep -Eq '^TARGET_PORT=8443$' "$REPORT"; then
  c3_pass=true
  c3_msg="TARGET_PORT=8443 recorded accurately."
  score=$((score + 25))
fi

# Check 4 (25 pts): PACKET_COUNT=37
c4_pass=false
c4_msg="PACKET_COUNT is missing or incorrect in /srv/captures/report.txt."
if [ -f "$REPORT" ] && grep -Eq '^PACKET_COUNT=37$' "$REPORT"; then
  c4_pass=true
  c4_msg="PACKET_COUNT=37 recorded accurately."
  score=$((score + 25))
fi

overall=false
if [ "$score" -eq "$max_score" ]; then
  overall=true
fi

printf '{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"Report file exists and capture is intact","passed":%s,"weight":25,"message":"%s"},{"name":"TOP_SRC_IP identified correctly","passed":%s,"weight":25,"message":"%s"},{"name":"TARGET_PORT identified correctly","passed":%s,"weight":25,"message":"%s"},{"name":"PACKET_COUNT identified correctly","passed":%s,"weight":25,"message":"%s"}]}\n' \
  "$overall" "$score" "$max_score" \
  "$c1_pass" "$c1_msg" \
  "$c2_pass" "$c2_msg" \
  "$c3_pass" "$c3_msg" \
  "$c4_pass" "$c4_msg"

if [ "$overall" = "true" ]; then
  exit 0
fi
exit 1
