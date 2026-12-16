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

probe_id="sre502-$(date +%s)-$$"

# Check 2 (20 pts): Proxied /healthz returns 200 with checkout-backend and echoed probe_id
c2_pass=false
c2_msg="GET http://127.0.0.1:8080/healthz did not return HTTP 200 from checkout-backend."
h_status=$(curl -sS --max-time 5 -H "X-Probe-Id: ${probe_id}-h" -o /tmp/verify-healthz.json -w '%{http_code}' 'http://127.0.0.1:8080/healthz' 2>/dev/null || true)
h_status=${h_status:-000}
if [ "$h_status" = "200" ]; then
  h_svc=$(jq -r '.service // ""' /tmp/verify-healthz.json 2>/dev/null || true)
  h_probe=$(jq -r '.probe_id // ""' /tmp/verify-healthz.json 2>/dev/null || true)
  if [ "$h_svc" = "checkout-backend" ] && [ "$h_probe" = "${probe_id}-h" ]; then
    c2_pass=true
    c2_msg="Proxied /healthz returned HTTP 200 from live checkout-backend."
    score=$((score + 20))
  else
    c2_msg="Proxied /healthz returned 200, but payload did not come from live checkout-backend."
  fi
else
  c2_msg="GET http://127.0.0.1:8080/healthz returned HTTP ${h_status} (expected 200)."
fi
rm -f /tmp/verify-healthz.json

# Check 3 (20 pts): Proxied /api/orders returns 200 with orders list and echoed probe_id
c3_pass=false
c3_msg="GET http://127.0.0.1:8080/api/orders did not return HTTP 200 from checkout-backend."
o_status=$(curl -sS --max-time 5 -H "X-Probe-Id: ${probe_id}-o" -o /tmp/verify-orders.json -w '%{http_code}' 'http://127.0.0.1:8080/api/orders' 2>/dev/null || true)
o_status=${o_status:-000}
if [ "$o_status" = "200" ]; then
  o_svc=$(jq -r '.service // ""' /tmp/verify-orders.json 2>/dev/null || true)
  o_probe=$(jq -r '.probe_id // ""' /tmp/verify-orders.json 2>/dev/null || true)
  o_count=$(jq -r '.orders | length' /tmp/verify-orders.json 2>/dev/null || echo 0)
  if [ "$o_svc" = "checkout-backend" ] && [ "$o_probe" = "${probe_id}-o" ] && [ "$o_count" -ge 2 ] 2>/dev/null; then
    c3_pass=true
    c3_msg="Proxied /api/orders returned HTTP 200 with live orders payload."
    score=$((score + 20))
  else
    c3_msg="Proxied /api/orders returned 200, but payload did not come from live checkout-backend."
  fi
else
  c3_msg="GET http://127.0.0.1:8080/api/orders returned HTTP ${o_status} (expected 200)."
fi
rm -f /tmp/verify-orders.json

overall=false
if [ "$score" -eq "$max_score" ]; then
  overall=true
fi

printf '{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"Nginx valid and listening on 127.0.0.1:8080","passed":%s,"weight":20,"message":"%s"},{"name":"Live /healthz proxied from checkout-backend","passed":%s,"weight":20,"message":"%s"},{"name":"Live /api/orders proxied from checkout-backend","passed":%s,"weight":20,"message":"%s"}]}\n' \
  "$overall" "$score" "$max_score" \
  "$c1_pass" "$c1_msg" \
  "$c2_pass" "$c2_msg" \
  "$c3_pass" "$c3_msg"

if [ "$overall" = "true" ]; then
  exit 0
fi
exit 1
