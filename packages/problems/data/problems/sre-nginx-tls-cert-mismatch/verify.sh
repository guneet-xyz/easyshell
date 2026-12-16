#!/bin/sh
set -u

score=0
max_score=100

PROD_CRT="/etc/ssl/sre/prod-app.crt"
PROD_KEY="/etc/ssl/sre/prod-app.key"

# Check 1 (20 pts): nginx -t passes and nginx listens on 127.0.0.1:8443
c1_pass=false
c1_msg="Nginx is not running with a valid configuration on 127.0.0.1:8443."
if nginx -t >/dev/null 2>&1 && pgrep -x nginx >/dev/null 2>&1; then
  if ss -tlnp 2>/dev/null | grep -Eq '127\.0\.0\.1:8443[[:space:]].*nginx'; then
    c1_pass=true
    c1_msg="Nginx configuration is valid and listening on 127.0.0.1:8443."
    score=$((score + 20))
  else
    c1_msg="Nginx is running, but not listening on 127.0.0.1:8443."
  fi
fi

# Check 2 (20 pts): /etc/ssl/sre/prod-app.key has mode 0600 (root:root) and matches prod-app.crt
c2_pass=false
c2_msg="/etc/ssl/sre/prod-app.key is missing, does not match prod-app.crt, or is not 0600."
if [ -f "$PROD_CRT" ] && [ -f "$PROD_KEY" ]; then
  k_mode=$(stat -c '%a' "$PROD_KEY" 2>/dev/null || true)
  k_owner=$(stat -c '%U:%G' "$PROD_KEY" 2>/dev/null || true)
  c_pub=$(openssl x509 -noout -pubkey -in "$PROD_CRT" 2>/dev/null || true)
  k_pub=$(openssl pkey -pubout -in "$PROD_KEY" 2>/dev/null || true)
  if [ "$k_mode" != "600" ] || [ "$k_owner" != "root:root" ]; then
    c2_msg="/etc/ssl/sre/prod-app.key must be root:root 0600 (got ${k_owner} ${k_mode})."
  elif [ -n "$c_pub" ] && [ "$c_pub" = "$k_pub" ]; then
    c2_pass=true
    c2_msg="/etc/ssl/sre/prod-app.key is hardened to root:root 0600 and matches prod-app.crt."
    score=$((score + 20))
  fi
fi

# Fetch live presented certificate from 127.0.0.1:8443
live_pem="/tmp/verify-live-cert.pem"
rm -f "$live_pem"
openssl s_client -connect 127.0.0.1:8443 -servername app.sre.internal </dev/null 2>/dev/null \
  | openssl x509 -out "$live_pem" 2>/dev/null || true

# Check 3 (20 pts): Live TLS cert is non-expired with CN=app.sre.internal and SAN DNS:app.sre.internal
c3_pass=false
c3_msg="Live TLS certificate on 127.0.0.1:8443 is missing or does not cover CN/SAN app.sre.internal."
if [ -s "$live_pem" ] && openssl x509 -checkend 0 -noout -in "$live_pem" >/dev/null 2>&1; then
  subj=$(openssl x509 -noout -subject -nameopt RFC2253 -in "$live_pem" 2>/dev/null | sed 's/^subject=[[:space:]]*//' || true)
  sans=$(openssl x509 -noout -ext subjectAltName -in "$live_pem" 2>/dev/null || true)
  if printf '%s\n' "$subj" | grep -Eq '(^|,)CN=app\.sre\.internal(,|$)' && \
     printf '%s\n' "$sans" | grep -q 'DNS:app\.sre\.internal'; then
    c3_pass=true
    c3_msg="Live TLS certificate is valid with CN=app.sre.internal and SAN DNS:app.sre.internal."
    score=$((score + 20))
  else
    c3_msg="Live TLS certificate does not match CN=app.sre.internal and SAN DNS:app.sre.internal."
  fi
fi

# Check 4 (20 pts): Live cert fingerprint matches /etc/ssl/sre/prod-app.crt
c4_pass=false
c4_msg="Live TLS certificate fingerprint does not match /etc/ssl/sre/prod-app.crt."
if [ -s "$live_pem" ] && [ -f "$PROD_CRT" ]; then
  live_fp=$(openssl x509 -noout -fingerprint -sha256 -in "$live_pem" 2>/dev/null || true)
  prod_fp=$(openssl x509 -noout -fingerprint -sha256 -in "$PROD_CRT" 2>/dev/null || true)
  if [ -n "$live_fp" ] && [ "$live_fp" = "$prod_fp" ]; then
    c4_pass=true
    c4_msg="Live TLS certificate matches /etc/ssl/sre/prod-app.crt exactly."
    score=$((score + 20))
  fi
fi
rm -f "$live_pem"

# Check 5 (20 pts): HTTPS GET returns HTTP 200 with /var/www/secure-app/index.html
c5_pass=false
c5_msg="HTTPS https://app.sre.internal:8443/ did not return HTTP 200 with secure-app index.html."
h_code=$(curl -ksS --max-time 5 --resolve app.sre.internal:8443:127.0.0.1 -o /tmp/verify-https.html -w '%{http_code}' 'https://app.sre.internal:8443/' 2>/dev/null || true)
h_code=${h_code:-000}
if [ "$h_code" = "200" ]; then
  expected_html=$(cat /var/www/secure-app/index.html 2>/dev/null || true)
  got_html=$(cat /tmp/verify-https.html 2>/dev/null || true)
  if [ -n "$expected_html" ] && [ "$got_html" = "$expected_html" ]; then
    c5_pass=true
    c5_msg="HTTPS https://app.sre.internal:8443/ returned HTTP 200 with expected content."
    score=$((score + 20))
  fi
else
  c5_msg="HTTPS https://app.sre.internal:8443/ returned HTTP ${h_code} (expected 200)."
fi
rm -f /tmp/verify-https.html

overall=false
if [ "$score" -eq "$max_score" ]; then
  overall=true
fi

printf '{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"Nginx valid and listening on 127.0.0.1:8443","passed":%s,"weight":20,"message":"%s"},{"name":"/etc/ssl/sre/prod-app.key hardened to 0600 and matches cert","passed":%s,"weight":20,"message":"%s"},{"name":"Live cert covers CN=app.sre.internal and SAN","passed":%s,"weight":20,"message":"%s"},{"name":"Live cert matches /etc/ssl/sre/prod-app.crt","passed":%s,"weight":20,"message":"%s"},{"name":"HTTPS 8443 serves /var/www/secure-app/index.html","passed":%s,"weight":20,"message":"%s"}]}\n' \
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
