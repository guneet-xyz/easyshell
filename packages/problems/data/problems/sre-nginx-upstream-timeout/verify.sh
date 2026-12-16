#!/bin/sh
set -u

score=0
max_score=60

# Check 1 (15 pts): nginx -t passes and nginx listens on 127.0.0.1:8080
c1_pass=false
c1_msg="Nginx is not running with a valid configuration on 127.0.0.1:8080."
if nginx -t >/dev/null 2>&1 && pgrep -x nginx >/dev/null 2>&1; then
  if ss -tlnp 2>/dev/null | grep -Eq '127\.0\.0\.1:8080[[:space:]].*nginx'; then
    c1_pass=true
    c1_msg="Nginx configuration is valid and listening on 127.0.0.1:8080."
    score=$((score + 15))
  else
    c1_msg="Nginx is running, but not listening on 127.0.0.1:8080."
  fi
fi

# Check 2 (20 pts): Effective proxy_read_timeout is at least 10 seconds
c2_pass=false
c2_msg="Effective proxy_read_timeout is missing or less than 10s."
read_timeout_sec=$(nginx -T 2>/dev/null | awk '
  {
    sub(/#.*/, "")
    if ($0 ~ /proxy_read_timeout[[:space:]]+/) {
      line = $0
      sub(/.*proxy_read_timeout[[:space:]]+/, "", line)
      sub(/;.*/, "", line)
      gsub(/^[[:space:]]+|[[:space:]]+$/, "", line)
      val = line
    }
  }
  END {
    if (val == "") { print -1; exit }
    if (val ~ /^[0-9]+ms$/) { sub(/ms$/, "", val); print int(val / 1000) }
    else if (val ~ /^[0-9]+s$/) { sub(/s$/, "", val); print int(val) }
    else if (val ~ /^[0-9]+m$/) { sub(/m$/, "", val); print int(val) * 60 }
    else if (val ~ /^[0-9]+h$/) { sub(/h$/, "", val); print int(val) * 3600 }
    else if (val ~ /^[0-9]+$/) { print int(val) }
    else { print -1 }
  }
' || echo -1)

if [ "$read_timeout_sec" -ge 10 ] 2>/dev/null; then
  c2_pass=true
  c2_msg="Configured proxy_read_timeout is ${read_timeout_sec}s (meets >= 10s SLA policy)."
  score=$((score + 20))
elif [ "$read_timeout_sec" -ge 0 ] 2>/dev/null; then
  c2_msg="Configured proxy_read_timeout is ${read_timeout_sec}s, which is below the 10s minimum."
fi

# Check 3 (25 pts): Live GET /api/reports/daily returns 200 with daily-summary and probe_id
probe_id="sre504-$(date +%s)-$$"
c3_pass=false
c3_msg="GET http://127.0.0.1:8080/api/reports/daily did not return HTTP 200."
r_status=$(curl -sS --max-time 8 -H "X-Probe-Id: ${probe_id}" -o /tmp/verify-report.json -w '%{http_code}' 'http://127.0.0.1:8080/api/reports/daily' 2>/dev/null || true)
r_status=${r_status:-000}
if [ "$r_status" = "200" ]; then
  r_svc=$(jq -r '.service // ""' /tmp/verify-report.json 2>/dev/null || true)
  r_rep=$(jq -r '.report // ""' /tmp/verify-report.json 2>/dev/null || true)
  r_prb=$(jq -r '.probe_id // ""' /tmp/verify-report.json 2>/dev/null || true)
  if [ "$r_svc" = "reports-engine" ] && [ "$r_rep" = "daily-summary" ] && [ "$r_prb" = "$probe_id" ]; then
    c3_pass=true
    c3_msg="Proxied /api/reports/daily completed with HTTP 200 and live reports-engine payload."
    score=$((score + 25))
  else
    c3_msg="Proxied /api/reports/daily returned 200, but payload did not come from live reports-engine."
  fi
else
  c3_msg="GET http://127.0.0.1:8080/api/reports/daily returned HTTP ${r_status} (expected 200)."
fi
rm -f /tmp/verify-report.json

overall=false
if [ "$score" -eq "$max_score" ]; then
  overall=true
fi

printf '{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"Nginx valid and listening on 127.0.0.1:8080","passed":%s,"weight":15,"message":"%s"},{"name":"proxy_read_timeout configured to >= 10s","passed":%s,"weight":20,"message":"%s"},{"name":"Live /api/reports/daily returns HTTP 200","passed":%s,"weight":25,"message":"%s"}]}\n' \
  "$overall" "$score" "$max_score" \
  "$c1_pass" "$c1_msg" \
  "$c2_pass" "$c2_msg" \
  "$c3_pass" "$c3_msg"

if [ "$overall" = "true" ]; then
  exit 0
fi
exit 1
