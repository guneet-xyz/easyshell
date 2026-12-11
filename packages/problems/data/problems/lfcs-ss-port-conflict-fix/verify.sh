#!/bin/sh
set -u

score=0
max_score=100

# Check 1 (25 pts): Rogue placeholder listener is stopped
c1_pass=false
c1_msg="Rogue placeholder listener is still running."
if ! pgrep -f 'placeholder-listener\.py' >/dev/null 2>&1; then
  c1_pass=true
  c1_msg="Rogue placeholder listener has been stopped."
  score=$((score + 25))
fi

# Check 2 (25 pts): Real billing API server process is running
c2_pass=false
c2_msg="Billing API process (/opt/billing-api/server.py) is not running."
if pgrep -f '/opt/billing-api/server\.py' >/dev/null 2>&1; then
  c2_pass=true
  c2_msg="Billing API process is running."
  score=$((score + 25))
fi

# Check 3 (25 pts): TCP listener active on 127.0.0.1:8085
c3_pass=false
c3_msg="No TCP socket is listening on 127.0.0.1:8085."
if ss -tln 2>/dev/null | grep -Eq '127\.0\.0\.1:8085[[:space:]]'; then
  c3_pass=true
  c3_msg="TCP socket is actively listening on 127.0.0.1:8085."
  score=$((score + 25))
fi

# Check 4 (25 pts): GET http://127.0.0.1:8085/status returns expected JSON
c4_pass=false
c4_msg="GET http://127.0.0.1:8085/status did not return expected billing-api JSON."
code=$(curl -sS --max-time 5 -o /dev/null -w '%{http_code}' http://127.0.0.1:8085/status 2>/dev/null || true)
if [ "$code" = "200" ]; then
  body=$(curl -fsS --max-time 5 http://127.0.0.1:8085/status 2>/dev/null || true)
  if [ "$body" = '{"service":"billing-api","ok":true}' ]; then
    c4_pass=true
    c4_msg="GET http://127.0.0.1:8085/status returned HTTP 200 with billing-api payload."
    score=$((score + 25))
  else
    c4_msg="GET http://127.0.0.1:8085/status returned unexpected body (possible rogue listener still bound)."
  fi
fi

overall=false
if [ "$score" -eq "$max_score" ]; then
  overall=true
fi

printf '{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"Rogue listener terminated","passed":%s,"weight":25,"message":"%s"},{"name":"Billing API process running","passed":%s,"weight":25,"message":"%s"},{"name":"Listening on 127.0.0.1:8085","passed":%s,"weight":25,"message":"%s"},{"name":"Billing API /status returns expected JSON","passed":%s,"weight":25,"message":"%s"}]}\n' \
  "$overall" "$score" "$max_score" \
  "$c1_pass" "$c1_msg" \
  "$c2_pass" "$c2_msg" \
  "$c3_pass" "$c3_msg" \
  "$c4_pass" "$c4_msg"

if [ "$overall" = "true" ]; then
  exit 0
fi
exit 1
