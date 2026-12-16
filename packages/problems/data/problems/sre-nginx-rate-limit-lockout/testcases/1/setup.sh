#!/usr/bin/env bash
set -euo pipefail

rm -f /etc/nginx/sites-enabled/default
mkdir -p /srv/runbooks /var/log/nginx

cat <<'EOF' > /etc/nginx/conf.d/ratelimit.conf
limit_req_zone $binary_remote_addr zone=api_limit:10m rate=1r/m;
EOF

cat <<'EOF' > /etc/nginx/sites-available/catalog
server {
    listen 127.0.0.1:8080;
    server_name localhost;

    access_log /var/log/nginx/catalog-access.log;
    error_log /var/log/nginx/error.log warn;

    location /api/ {
        limit_req zone=api_limit;
        proxy_pass http://api:8080;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    }
}
EOF

ln -sf /etc/nginx/sites-available/catalog /etc/nginx/sites-enabled/catalog

cat <<'EOF' > /srv/runbooks/ratelimit-incident.md
# INC-1156: Catalog API Returning 503 Under Normal 5-Request Bursts

- **Symptom:** Normal frontend page loads issue 5 parallel/consecutive requests to `http://127.0.0.1:8080/api/items`, and requests 2–5 fail with `503 Service Temporarily Unavailable`.
- **Policy:** Rate limiting MUST remain active on zone `api_limit`:
  - Sustained rate between `5r/s` and `20r/s` (recommended: `10r/s`) in `/etc/nginx/conf.d/ratelimit.conf`.
  - Burst allowance between `5` and `25` (recommended: `burst=10`) with `nodelay` in `/etc/nginx/sites-available/catalog`.
EOF
