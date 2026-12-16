#!/bin/sh
set -u

score=0
max_score=60

# Check 1 (20 pts): nginx -t passes and nginx listens on 127.0.0.1:8080
c1_pass=false
c1_msg="Nginx is not running with a valid configuration on 127.0.0.1:8080."
if nginx -t >/dev/null 2>&1 && pgrep -x nginx >/dev/null 2>&1; then
  if ss -tlnp 2>/dev/null | grep -Eq '127\.0\.0\.1:8080[[:space:]].*nginx'; then
    c1_pass=true
    c1_msg="Nginx configuration is valid and listening on 127.0.0.1:8080."
    score=$((score + 20))
  else
    c1_msg="Nginx is running, but not listening on 127.0.0.1:8080."
  fi
fi

probe_id="srehdr-$(date +%s)-$$"

# Check 2 (20 pts): Standard proxied request with Host: portal.internal returns 200 with echoed headers
c2_pass=false
c2_msg="Proxied GET /api/profile did not return HTTP 200 with expected Host, X-Real-IP, and X-Forwarded-Proto."
st1=$(curl -sS --max-time 5 \
  -H "Host: portal.internal" \
  -H "X-Probe-Id: ${probe_id}-1" \
  -o /tmp/verify-p1.json -w '%{http_code}' \
  'http://127.0.0.1:8080/api/profile' 2>/dev/null || true)
st1=${st1:-000}
if [ "$st1" = "200" ]; then
  svc=$(jq -r '.service // ""' /tmp/verify-p1.json 2>/dev/null || true)
  host=$(jq -r '.host // ""' /tmp/verify-p1.json 2>/dev/null || true)
  cip=$(jq -r '.client_ip // ""' /tmp/verify-p1.json 2>/dev/null || true)
  proto=$(jq -r '.proto // ""' /tmp/verify-p1.json 2>/dev/null || true)
  prb=$(jq -r '.probe_id // ""' /tmp/verify-p1.json 2>/dev/null || true)
  if [ "$svc" = "portal-api" ] && [ "$host" = "portal.internal" ] && [ "$cip" = "127.0.0.1" ] && [ "$proto" = "http" ] && [ "$prb" = "${probe_id}-1" ]; then
    c2_pass=true
    c2_msg="Proxied /api/profile returned 200 with Host=portal.internal, X-Real-IP=127.0.0.1, X-Forwarded-Proto=http."
    score=$((score + 20))
  else
    c2_msg="Proxied /api/profile returned 200, but forwarded header fields did not match expected values."
  fi
else
  c2_msg="GET http://127.0.0.1:8080/api/profile returned HTTP ${st1} (expected 200)."
fi
rm -f /tmp/verify-p1.json

# Check 3 (20 pts): Existing X-Forwarded-For chain is preserved and appended ($proxy_add_x_forwarded_for)
c3_pass=false
c3_msg="X-Forwarded-For did not preserve existing client IP 203.0.113.10 and append 127.0.0.1."
st2=$(curl -sS --max-time 5 \
  -H "Host: portal.internal" \
  -H "X-Forwarded-For: 203.0.113.10" \
  -H "X-Probe-Id: ${probe_id}-2" \
  -o /tmp/verify-p2.json -w '%{http_code}' \
  'http://127.0.0.1:8080/api/profile' 2>/dev/null || true)
st2=${st2:-000}
if [ "$st2" = "200" ]; then
  xff=$(jq -r '.forwarded_for // ""' /tmp/verify-p2.json 2>/dev/null || true)
  prb2=$(jq -r '.probe_id // ""' /tmp/verify-p2.json 2>/dev/null || true)
  if [ "$prb2" = "${probe_id}-2" ] && printf '%s\n' "$xff" | grep -q '203\.0\.113\.10' && printf '%s\n' "$xff" | grep -q '127\.0\.0\.1'; then
    c3_pass=true
    c3_msg="X-Forwarded-For preserved existing chain and appended 127.0.0.1."
    score=$((score + 20))
  else
    c3_msg="X-Forwarded-For was overwritten instead of appending via proxy_add_x_forwarded_for."
  fi
fi
rm -f /tmp/verify-p2.json

overall=false
if [ "$score" -eq "$max_score" ]; then
  overall=true
fi

printf '{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"Nginx valid and listening on 127.0.0.1:8080","passed":%s,"weight":20,"message":"%s"},{"name":"Host, X-Real-IP, and X-Forwarded-Proto forwarded","passed":%s,"weight":20,"message":"%s"},{"name":"X-Forwarded-For preserves and appends client chain","passed":%s,"weight":20,"message":"%s"}]}\n' \
  "$overall" "$score" "$max_score" \
  "$c1_pass" "$c1_msg" \
  "$c2_pass" "$c2_msg" \
  "$c3_pass" "$c3_msg"

if [ "$overall" = "true" ]; then
  exit 0
fi
exit 1
