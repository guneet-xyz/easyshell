#!/bin/sh
set -u

score=0
max_score=100

# Check 1 (25 pts): app-proxy symlink enabled, default removed, nginx -t passes
c1_pass=false
c1_msg="Nginx site app-proxy is not properly enabled or nginx -t failed."
if [ -e /etc/nginx/sites-enabled/default ] || [ -L /etc/nginx/sites-enabled/default ]; then
  c1_msg="/etc/nginx/sites-enabled/default must be removed."
elif [ ! -L /etc/nginx/sites-enabled/app-proxy ]; then
  c1_msg="/etc/nginx/sites-enabled/app-proxy must be a symlink to /etc/nginx/sites-available/app-proxy."
else
  target=$(readlink -f /etc/nginx/sites-enabled/app-proxy 2>/dev/null || true)
  if [ "$target" != "/etc/nginx/sites-available/app-proxy" ] || [ ! -f /etc/nginx/sites-available/app-proxy ]; then
    c1_msg="/etc/nginx/sites-enabled/app-proxy does not point to /etc/nginx/sites-available/app-proxy."
  elif ! nginx -t >/dev/null 2>&1; then
    c1_msg="Nginx configuration test (nginx -t) failed."
  else
    c1_pass=true
    c1_msg="app-proxy symlink enabled, default removed, and nginx -t passed."
    score=$((score + 25))
  fi
fi

# Check 2 (25 pts): nginx running and listening on 127.0.0.1:8080
c2_pass=false
c2_msg="Nginx is not running and listening on 127.0.0.1:8080."
if pgrep -x nginx >/dev/null 2>&1; then
  if ss -tlnp 2>/dev/null | grep -Eq '127\.0\.0\.1:8080[[:space:]].*nginx'; then
    c2_pass=true
    c2_msg="Nginx is running and listening on 127.0.0.1:8080."
    score=$((score + 25))
  else
    c2_msg="Nginx is running, but not bound to 127.0.0.1:8080."
  fi
fi

# Check 3 (25 pts): Live GET http://127.0.0.1:8080/api/info returns {"upstream":"app-v2"}
c3_pass=false
c3_msg="GET http://127.0.0.1:8080/api/info did not return expected upstream payload."
code=$(curl -sS --max-time 5 -o /dev/null -w '%{http_code}' http://127.0.0.1:8080/api/info 2>/dev/null || true)
if [ "$code" = "200" ]; then
  body=$(curl -fsS --max-time 5 http://127.0.0.1:8080/api/info 2>/dev/null || true)
  if [ "$body" = '{"upstream":"app-v2"}' ]; then
    c3_pass=true
    c3_msg="GET http://127.0.0.1:8080/api/info returned HTTP 200 with upstream payload."
    score=$((score + 25))
  else
    c3_msg="GET http://127.0.0.1:8080/api/info returned HTTP 200 with unexpected body."
  fi
elif [ -n "$code" ] && [ "$code" != "000" ]; then
  c3_msg="GET http://127.0.0.1:8080/api/info returned HTTP ${code} (check proxy_pass trailing slash)."
fi

# Check 4 (25 pts): Host and X-Forwarded-For headers forwarded to upstream
c4_pass=false
c4_msg="Proxied request did not forward Host and X-Forwarded-For headers."
hdrs=$(curl -sS --max-time 5 -D - -o /dev/null -H 'Host: proxycheck.local' http://127.0.0.1:8080/api/info 2>/dev/null | tr -d '\r' || true)
if printf '%s\n' "$hdrs" | grep -Eiq '^x-seen-host:[[:space:]]*proxycheck\.local(:8080)?$' && \
   printf '%s\n' "$hdrs" | grep -Eiq '^x-seen-xff:[[:space:]]*.*127\.0\.0\.1'; then
  c4_pass=true
  c4_msg="Nginx forwarded Host and X-Forwarded-For headers to the upstream backend."
  score=$((score + 25))
fi

overall=false
if [ "$score" -eq "$max_score" ]; then
  overall=true
fi

printf '{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"app-proxy enabled, default removed, nginx -t valid","passed":%s,"weight":25,"message":"%s"},{"name":"Nginx listening on 127.0.0.1:8080","passed":%s,"weight":25,"message":"%s"},{"name":"Proxied /api/info returns upstream JSON","passed":%s,"weight":25,"message":"%s"},{"name":"Host and X-Forwarded-For headers forwarded","passed":%s,"weight":25,"message":"%s"}]}\n' \
  "$overall" "$score" "$max_score" \
  "$c1_pass" "$c1_msg" \
  "$c2_pass" "$c2_msg" \
  "$c3_pass" "$c3_msg" \
  "$c4_pass" "$c4_msg"

if [ "$overall" = "true" ]; then
  exit 0
fi
exit 1
