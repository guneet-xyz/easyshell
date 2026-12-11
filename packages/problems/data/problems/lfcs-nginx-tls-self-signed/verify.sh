#!/bin/sh
set -u

score=0
max_score=100

CRT=/etc/ssl/certs/portal.crt
KEY=/etc/ssl/private/portal.key

# Check 1 (20 pts): Cert and key exist, key mode 0600, valid non-expired X.509 cert with CN=portal.local
c1_pass=false
c1_msg="TLS certificate or private key is missing or invalid."
if [ -f "$CRT" ] && [ -f "$KEY" ]; then
  key_mode=$(stat -c '%a' "$KEY" 2>/dev/null || true)
  if [ "$key_mode" != "600" ]; then
    c1_msg="/etc/ssl/private/portal.key must have permissions 0600 (got ${key_mode})."
  elif ! openssl x509 -noout -in "$CRT" >/dev/null 2>&1; then
    c1_msg="/etc/ssl/certs/portal.crt is not a valid X.509 certificate."
  elif ! openssl x509 -checkend 0 -noout -in "$CRT" >/dev/null 2>&1; then
    c1_msg="/etc/ssl/certs/portal.crt is expired."
  else
    subj=$(openssl x509 -noout -subject -nameopt RFC2253 -in "$CRT" 2>/dev/null | sed 's/^subject=[[:space:]]*//' || true)
    if printf '%s\n' "$subj" | grep -Eq '(^|,)CN=portal\.local(,|$)'; then
      c1_pass=true
      c1_msg="Valid self-signed certificate for CN=portal.local and 0600 private key found."
      score=$((score + 20))
    else
      c1_msg="Certificate subject must include CN=portal.local."
    fi
  fi
fi

# Check 2 (20 pts): Certificate public key matches private key
c2_pass=false
c2_msg="Certificate and private key do not match."
if [ -f "$CRT" ] && [ -f "$KEY" ]; then
  crt_pub=$(openssl x509 -noout -pubkey -in "$CRT" 2>/dev/null || true)
  key_pub=$(openssl pkey -pubout -in "$KEY" 2>/dev/null || true)
  if [ -n "$crt_pub" ] && [ "$crt_pub" = "$key_pub" ]; then
    c2_pass=true
    c2_msg="Certificate public key matches /etc/ssl/private/portal.key."
    score=$((score + 20))
  fi
fi

# Check 3 (20 pts): nginx -t passes and nginx listens on 127.0.0.1:8080 and 127.0.0.1:8443
c3_pass=false
c3_msg="Nginx is not running with a valid config on ports 8080 and 8443."
if nginx -t >/dev/null 2>&1 && pgrep -x nginx >/dev/null 2>&1; then
  sockets=$(ss -tlnp 2>/dev/null || true)
  if printf '%s\n' "$sockets" | grep -Eq '127\.0\.0\.1:8080[[:space:]].*nginx' && \
     printf '%s\n' "$sockets" | grep -Eq '127\.0\.0\.1:8443[[:space:]].*nginx'; then
    c3_pass=true
    c3_msg="Nginx config is valid and listening on 127.0.0.1:8080 and 127.0.0.1:8443."
    score=$((score + 20))
  else
    c3_msg="Nginx is running, but not listening on both 127.0.0.1:8080 and 127.0.0.1:8443."
  fi
fi

# Check 4 (20 pts): HTTP 127.0.0.1:8080 redirects with 301 preserving $request_uri
c4_pass=false
c4_msg="HTTP 127.0.0.1:8080 did not return a 301 redirect to https://portal.local:8443 with request URI preserved."
redir_code=$(curl -sS --max-time 5 -o /dev/null -w '%{http_code}' 'http://127.0.0.1:8080/dashboard?tab=1' 2>/dev/null || true)
redir_loc=$(curl -sS --max-time 5 -D - -o /dev/null 'http://127.0.0.1:8080/dashboard?tab=1' 2>/dev/null | tr -d '\r' | awk 'tolower($1)=="location:" {print $2; exit}' || true)
if [ "$redir_code" = "301" ] && [ "$redir_loc" = "https://portal.local:8443/dashboard?tab=1" ]; then
  c4_pass=true
  c4_msg="HTTP 127.0.0.1:8080 returned 301 to https://portal.local:8443/dashboard?tab=1."
  score=$((score + 20))
fi

# Check 5 (20 pts): HTTPS 127.0.0.1:8443 serves /var/www/portal/index.html
c5_pass=false
c5_msg="HTTPS https://127.0.0.1:8443/ did not return /var/www/portal/index.html."
https_code=$(curl -ksS --max-time 5 -o /dev/null -w '%{http_code}' 'https://127.0.0.1:8443/' 2>/dev/null || true)
if [ "$https_code" = "200" ]; then
  https_body=$(curl -kfsS --max-time 5 'https://127.0.0.1:8443/' 2>/dev/null || true)
  expected_body=$(cat /var/www/portal/index.html 2>/dev/null || true)
  if [ -n "$expected_body" ] && [ "$https_body" = "$expected_body" ]; then
    c5_pass=true
    c5_msg="HTTPS https://127.0.0.1:8443/ returned HTTP 200 with portal index.html."
    score=$((score + 20))
  fi
fi

overall=false
if [ "$score" -eq "$max_score" ]; then
  overall=true
fi

printf '{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"Self-signed cert (CN=portal.local) and 0600 key","passed":%s,"weight":20,"message":"%s"},{"name":"Certificate and private key match","passed":%s,"weight":20,"message":"%s"},{"name":"Nginx valid and listening on 8080 & 8443","passed":%s,"weight":20,"message":"%s"},{"name":"HTTP 8080 redirects 301 to HTTPS 8443","passed":%s,"weight":20,"message":"%s"},{"name":"HTTPS 8443 serves /var/www/portal/index.html","passed":%s,"weight":20,"message":"%s"}]}\n' \
  "$overall" "$score" "$max_score" \
  "$c1_pass" "$c1_msg" \
  "$c2_pass" "$c2_msg" \
  "$c3_pass" "$c3_msg" \
  "$c4_pass" "$c4_msg" \
  "$c5_pass" "$c5_msg"

if [ "$overall" = "true" ]; then
  exit 0
fi
exit 1
