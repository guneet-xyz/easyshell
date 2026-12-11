#!/bin/sh
set -u

score=0
max_score=100

# Check 1 (25 pts): nginx -t passes
c1_pass=false
c1_msg="Nginx configuration test (nginx -t) failed."
if nginx -t >/dev/null 2>&1; then
  c1_pass=true
  c1_msg="Nginx configuration syntax is valid (nginx -t passed)."
  score=$((score + 25))
fi

# Check 2 (25 pts): /etc/nginx/sites-enabled/app.conf symlink points to /etc/nginx/sites-available/app.conf
c2_pass=false
c2_msg="Symlink /etc/nginx/sites-enabled/app.conf is missing."
if [ -L /etc/nginx/sites-enabled/app.conf ]; then
  _target=$(readlink -f /etc/nginx/sites-enabled/app.conf 2>/dev/null || true)
  if [ "$_target" = "/etc/nginx/sites-available/app.conf" ] && [ -f /etc/nginx/sites-available/app.conf ]; then
    c2_pass=true
    c2_msg="Site /etc/nginx/sites-enabled/app.conf is enabled via symlink to /etc/nginx/sites-available/app.conf."
    score=$((score + 25))
  else
    c2_msg="/etc/nginx/sites-enabled/app.conf must be a symlink pointing to /etc/nginx/sites-available/app.conf."
  fi
elif [ -e /etc/nginx/sites-enabled/app.conf ]; then
  c2_msg="/etc/nginx/sites-enabled/app.conf exists but is not a symlink to /etc/nginx/sites-available/app.conf."
fi

# Check 3 (25 pts): nginx process running and listening on port 8080
c3_pass=false
c3_msg="Nginx is not running."
if pgrep -x nginx >/dev/null 2>&1; then
  if ss -tlnp 2>/dev/null | grep -Eq ':8080[[:space:]].*nginx'; then
    c3_pass=true
    c3_msg="Nginx is running and listening on TCP port 8080."
    score=$((score + 25))
  else
    c3_msg="Nginx is running but is not listening on TCP port 8080."
  fi
fi

# Check 4 (25 pts): http://127.0.0.1:8080/health returns HTTP 200 with body ok
c4_pass=false
c4_msg="GET http://127.0.0.1:8080/health is unreachable."
_code=$(curl -sS --max-time 5 -o /dev/null -w '%{http_code}' http://127.0.0.1:8080/health 2>/dev/null || true)
if [ "$_code" = "200" ]; then
  _body=$(curl -fsS --max-time 5 http://127.0.0.1:8080/health 2>/dev/null || true)
  if [ "$_body" = "ok" ]; then
    c4_pass=true
    c4_msg="GET http://127.0.0.1:8080/health returned HTTP 200 with body ok."
    score=$((score + 25))
  else
    c4_msg="GET http://127.0.0.1:8080/health returned HTTP 200, but body did not equal ok."
  fi
elif [ -n "$_code" ] && [ "$_code" != "000" ]; then
  c4_msg="GET http://127.0.0.1:8080/health returned a non-200 HTTP status."
fi

overall=false
if [ "$score" -eq "$max_score" ]; then
  overall=true
fi

printf '{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"Nginx configuration valid","passed":%s,"weight":25,"message":"%s"},{"name":"Site app.conf enabled via symlink","passed":%s,"weight":25,"message":"%s"},{"name":"Nginx listening on port 8080","passed":%s,"weight":25,"message":"%s"},{"name":"Health endpoint returns 200 ok","passed":%s,"weight":25,"message":"%s"}]}\n' \
  "$overall" "$score" "$max_score" \
  "$c1_pass" "$c1_msg" \
  "$c2_pass" "$c2_msg" \
  "$c3_pass" "$c3_msg" \
  "$c4_pass" "$c4_msg"

if [ "$overall" = "true" ]; then
  exit 0
fi
exit 1
