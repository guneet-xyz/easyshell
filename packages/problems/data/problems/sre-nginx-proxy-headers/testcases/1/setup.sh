#!/usr/bin/env bash
set -euo pipefail

rm -f /etc/nginx/sites-enabled/default
mkdir -p /srv/runbooks /var/log/nginx

cat <<'EOF' > /etc/nginx/sites-available/portal
server {
    listen 127.0.0.1:8080;
    server_name portal.internal;

    access_log /var/log/nginx/portal-access.log;
    error_log /var/log/nginx/error.log warn;

    location / {
        proxy_pass http://app:8080;
    }
}
EOF

ln -sf /etc/nginx/sites-available/portal /etc/nginx/sites-enabled/portal

cat <<'EOF' > /srv/runbooks/proxy-headers-incident.md
# INC-1089: Portal API Rejecting Proxied Requests with 403 Forbidden

- **Symptom:** `curl -H "Host: portal.internal" http://127.0.0.1:8080/api/profile` returns HTTP `403 Forbidden` with `invalid_proxy_headers`.
- **Cause:** The upstream `portal-api` at `app:8080` enforces strict reverse-proxy headers:
  - `Host` preserved as the client host (`$host`)
  - `X-Real-IP` set to client IP (`$remote_addr`)
  - `X-Forwarded-For` appending to any existing chain (`$proxy_add_x_forwarded_for`)
  - `X-Forwarded-Proto` set to the incoming request scheme (`$scheme`)
EOF
