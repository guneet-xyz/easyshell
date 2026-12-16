#!/usr/bin/env bash
set -euo pipefail

rm -f /etc/nginx/sites-enabled/default
mkdir -p /srv/runbooks /var/log/nginx

cat <<'EOF' > /etc/nginx/sites-available/checkout
upstream checkout_backend {
    server backend:9090;
}

server {
    listen 127.0.0.1:8080;
    server_name localhost;

    access_log /var/log/nginx/checkout-access.log;
    error_log /var/log/nginx/error.log warn;

    location / {
        proxy_pass http://checkout_backend;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    }
}
EOF

ln -sf /etc/nginx/sites-available/checkout /etc/nginx/sites-enabled/checkout

cat <<'EOF' > /srv/runbooks/checkout-incident.md
# INC-1042: Checkout Reverse Proxy Returning 502 Bad Gateway

- **Symptom:** Requests to `http://127.0.0.1:8080/healthz` and `http://127.0.0.1:8080/api/orders` fail with `502 Bad Gateway`.
- **Architecture:** Nginx on `127.0.0.1:8080` proxies traffic to the isolated upstream service reachable on the internal network at `backend:8080`.
- **Logs:** `/var/log/nginx/error.log` and `/var/log/nginx/checkout-access.log`.
EOF
