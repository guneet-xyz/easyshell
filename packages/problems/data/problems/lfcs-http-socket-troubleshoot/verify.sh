#!/bin/sh
set -u

score=0
max_score=100

CONF=/etc/healthcheck/targets.conf
RESULT=/var/log/healthcheck/result.txt

# Check 1 (25 pts): metrics.local resolves to 127.0.0.1 and bad 198.51.100.77 entry removed
c1_pass=false
c1_msg="metrics.local does not resolve cleanly to 127.0.0.1."
if grep -Eq '^[[:space:]]*198\.51\.100\.77[[:space:]].*metrics\.local' /etc/hosts 2>/dev/null; then
  c1_msg="Stale 198.51.100.77 metrics.local entry is still present in /etc/hosts."
else
  m_ip=$(getent hosts metrics.local 2>/dev/null | awk '{print $1; exit}' || true)
  if [ "$m_ip" = "127.0.0.1" ]; then
    c1_pass=true
    c1_msg="metrics.local resolves to 127.0.0.1 and stale entry was removed."
    score=$((score + 25))
  fi
fi

# Check 2 (25 pts): /etc/healthcheck/targets.conf has TARGET_HOST=metrics.local, TARGET_PORT=18090, TARGET_PATH=/healthz
c2_pass=false
c2_msg="/etc/healthcheck/targets.conf does not specify metrics.local, port 18090, and path /healthz."
if [ -f "$CONF" ]; then
  t_host=$(awk -F= '/^[[:space:]]*TARGET_HOST=/ {print $2}' "$CONF" | tail -n 1 | tr -d '[:space:]')
  t_port=$(awk -F= '/^[[:space:]]*TARGET_PORT=/ {print $2}' "$CONF" | tail -n 1 | tr -d '[:space:]')
  t_path=$(awk -F= '/^[[:space:]]*TARGET_PATH=/ {print $2}' "$CONF" | tail -n 1 | tr -d '[:space:]')
  if [ "$t_host" = "metrics.local" ] && [ "$t_port" = "18090" ] && [ "$t_path" = "/healthz" ]; then
    c2_pass=true
    c2_msg="/etc/healthcheck/targets.conf points to metrics.local:18090/healthz."
    score=$((score + 25))
  fi
fi

# Check 3 (25 pts): Running /usr/local/bin/verify-targets.sh live succeeds
c3_pass=false
c3_msg="Running /usr/local/bin/verify-targets.sh failed."
live_out=$(/usr/local/bin/verify-targets.sh 2>/dev/null || true)
if /usr/local/bin/verify-targets.sh >/dev/null 2>&1 && \
   [ "$live_out" = "HEALTHCHECK PASS http://metrics.local:18090/healthz" ]; then
  c3_pass=true
  c3_msg="Live /usr/local/bin/verify-targets.sh passed against http://metrics.local:18090/healthz."
  score=$((score + 25))
fi

# Check 4 (25 pts): /var/log/healthcheck/result.txt contains passing output
c4_pass=false
c4_msg="/var/log/healthcheck/result.txt is missing or does not contain the passing healthcheck output."
if [ -f "$RESULT" ] && grep -Fq "HEALTHCHECK PASS http://metrics.local:18090/healthz" "$RESULT" 2>/dev/null; then
  c4_pass=true
  c4_msg="/var/log/healthcheck/result.txt recorded the passing healthcheck output."
  score=$((score + 25))
fi

overall=false
if [ "$score" -eq "$max_score" ]; then
  overall=true
fi

printf '{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"metrics.local resolves to 127.0.0.1 in /etc/hosts","passed":%s,"weight":25,"message":"%s"},{"name":"/etc/healthcheck/targets.conf configured for 18090 /healthz","passed":%s,"weight":25,"message":"%s"},{"name":"Live /usr/local/bin/verify-targets.sh passes","passed":%s,"weight":25,"message":"%s"},{"name":"Passing output saved to /var/log/healthcheck/result.txt","passed":%s,"weight":25,"message":"%s"}]}\n' \
  "$overall" "$score" "$max_score" \
  "$c1_pass" "$c1_msg" \
  "$c2_pass" "$c2_msg" \
  "$c3_pass" "$c3_msg" \
  "$c4_pass" "$c4_msg"

if [ "$overall" = "true" ]; then
  exit 0
fi
exit 1
