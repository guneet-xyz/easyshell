#!/usr/bin/env bash
set -euo pipefail

rm -f /etc/nginx/sites-enabled/default
mkdir -p /etc/ssl/sre /var/www/secure-app /srv/runbooks /var/log/nginx

cat <<'EOF' > /var/www/secure-app/index.html
<h1>SRE Secure App - TLS Healthy</h1>
EOF

# 1. Valid production pair for app.sre.internal (intentionally left with insecure 0644 key mode)
openssl req -x509 -newkey rsa:2048 -nodes -days 365 \
  -keyout /etc/ssl/sre/prod-app.key \
  -out /etc/ssl/sre/prod-app.crt \
  -subj "/O=SRE Ops/CN=app.sre.internal" \
  -addext "subjectAltName=DNS:app.sre.internal,DNS:www.app.sre.internal" 2>/dev/null
chown root:root /etc/ssl/sre/prod-app.crt /etc/ssl/sre/prod-app.key
chmod 0644 /etc/ssl/sre/prod-app.crt /etc/ssl/sre/prod-app.key

# 2. Decoy matching pair for staging.internal (wrong CN/SAN)
openssl req -x509 -newkey rsa:2048 -nodes -days 365 \
  -keyout /etc/ssl/sre/staging.key \
  -out /etc/ssl/sre/staging.crt \
  -subj "/O=SRE Ops/CN=staging.internal" \
  -addext "subjectAltName=DNS:staging.internal" 2>/dev/null
chown root:root /etc/ssl/sre/staging.crt /etc/ssl/sre/staging.key
chmod 0600 /etc/ssl/sre/staging.key
chmod 0644 /etc/ssl/sre/staging.crt

# 3. Broken mismatched pair (cert from one keypair, private key from another)
openssl req -x509 -newkey rsa:2048 -nodes -days 365 \
  -keyout /tmp/legacy-throwaway.key \
  -out /etc/ssl/sre/legacy-mismatch.crt \
  -subj "/O=SRE Ops/CN=app.sre.internal" \
  -addext "subjectAltName=DNS:app.sre.internal" 2>/dev/null
openssl genrsa -out /etc/ssl/sre/legacy-mismatch.key 2048 2>/dev/null
rm -f /tmp/legacy-throwaway.key
chown root:root /etc/ssl/sre/legacy-mismatch.crt /etc/ssl/sre/legacy-mismatch.key
chmod 0600 /etc/ssl/sre/legacy-mismatch.key
chmod 0644 /etc/ssl/sre/legacy-mismatch.crt

cat <<'EOF' > /etc/nginx/sites-available/secure-app
server {
    listen 127.0.0.1:8080;
    server_name app.sre.internal;
    return 301 https://app.sre.internal:8443$request_uri;
}

server {
    listen 127.0.0.1:8443 ssl;
    server_name app.sre.internal;

    ssl_certificate /etc/ssl/sre/legacy-mismatch.crt;
    ssl_certificate_key /etc/ssl/sre/legacy-mismatch.key;

    access_log /var/log/nginx/secure-app-access.log;
    error_log /var/log/nginx/error.log warn;

    root /var/www/secure-app;
    index index.html;

    location / {
        try_files $uri $uri/ =404;
    }
}
EOF

ln -sf /etc/nginx/sites-available/secure-app /etc/nginx/sites-enabled/secure-app

cat <<'EOF' > /srv/runbooks/tls-incident.md
# INC-1244: HTTPS Endpoint Down After Certificate Renewal

- **Symptom:** Nginx failed to restart after certificate rotation; port `127.0.0.1:8443` is down.
- **Certificate Directory:** `/etc/ssl/sre/` contains multiple certificate/key pairs.
- **Target:** Serve `app.sre.internal` on `127.0.0.1:8443` using the matching, valid certificate and key in `/etc/ssl/sre/` whose Subject CN and SAN cover `app.sre.internal`, with the private key restricted to `0600`.
EOF
