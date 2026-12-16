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

# Check 2 (20 pts): Active limit_req_zone (5r/s-20r/s) and limit_req with burst (5-25) and nodelay
c2_pass=false
c2_msg="Rate limiting policy is missing or outside allowed bounds (rate 5r/s-20r/s, burst 5-25 with nodelay)."
cfg=$(nginx -T 2>/dev/null | sed 's/#.*//' || true)

rate_rps=$(printf '%s\n' "$cfg" | awk '
  /limit_req_zone[[:space:]]/ && /zone=api_limit:/ {
    if (match($0, /rate=[0-9]+r\/s/)) {
      s = substr($0, RSTART + 5, RLENGTH - 8)
      val = int(s)
    }
  }
  END { if (val == "") print -1; else print val }
' || echo -1)

req_ok=$(printf '%s\n' "$cfg" | awk '
  /limit_req[[:space:]]/ && /zone=api_limit([[:space:]]|;)/ && /nodelay/ {
    if (match($0, /burst=[0-9]+/)) {
      b = int(substr($0, RSTART + 6, RLENGTH - 6))
      if (b >= 5 && b <= 25) ok = 1
    }
  }
  END { print (ok ? "yes" : "no") }
' || echo "no")

if [ "$rate_rps" -ge 5 ] 2>/dev/null && [ "$rate_rps" -le 20 ] 2>/dev/null && [ "$req_ok" = "yes" ]; then
  c2_pass=true
  c2_msg="Active api_limit zone configured (${rate_rps}r/s) with valid burst and nodelay."
  score=$((score + 20))
else
  if [ "$rate_rps" -lt 5 ] 2>/dev/null || [ "$rate_rps" -gt 20 ] 2>/dev/null; then
    c2_msg="limit_req_zone api_limit rate must be between 5r/s and 20r/s."
  else
    c2_msg="limit_req zone=api_limit must remain active with burst (5-25) and nodelay."
  fi
fi

# Check 3 (25 pts): 5-request rapid burst all return HTTP 200 with echoed probe_id
# Wait briefly so Nginx's leaky bucket drains even at the minimum valid policy
# (rate=5r/s, burst=5 nodelay) after prior checklist curls or repeated evaluations.
sleep 1.2
c3_pass=false
c3_msg="5-request burst against /api/items failed or was throttled."
ok_count=0
probe_base="sre503-$(date +%s)-$$"
for i in 1 2 3 4 5; do
  pid="${probe_base}-${i}"
  st=$(curl -sS --max-time 3 -H "X-Probe-Id: ${pid}" -o /tmp/verify-rl.json -w '%{http_code}' 'http://127.0.0.1:8080/api/items' 2>/dev/null || true)
  st=${st:-000}
  if [ "$st" = "200" ]; then
    svc=$(jq -r '.service // ""' /tmp/verify-rl.json 2>/dev/null || true)
    prb=$(jq -r '.probe_id // ""' /tmp/verify-rl.json 2>/dev/null || true)
    if [ "$svc" = "catalog-api" ] && [ "$prb" = "$pid" ]; then
      ok_count=$((ok_count + 1))
    fi
  fi
done
rm -f /tmp/verify-rl.json

if [ "$ok_count" -eq 5 ]; then
  c3_pass=true
  c3_msg="All 5 rapid burst requests to /api/items returned HTTP 200 from catalog-api."
  score=$((score + 25))
else
  c3_msg="Only ${ok_count}/5 rapid burst requests succeeded with HTTP 200 from catalog-api."
fi

overall=false
if [ "$score" -eq "$max_score" ]; then
  overall=true
fi

printf '{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"Nginx valid and listening on 127.0.0.1:8080","passed":%s,"weight":15,"message":"%s"},{"name":"Active rate limit (5-20r/s) with burst (5-25) and nodelay","passed":%s,"weight":20,"message":"%s"},{"name":"5-request burst returns HTTP 200 from catalog-api","passed":%s,"weight":25,"message":"%s"}]}\n' \
  "$overall" "$score" "$max_score" \
  "$c1_pass" "$c1_msg" \
  "$c2_pass" "$c2_msg" \
  "$c3_pass" "$c3_msg"

if [ "$overall" = "true" ]; then
  exit 0
fi
exit 1
