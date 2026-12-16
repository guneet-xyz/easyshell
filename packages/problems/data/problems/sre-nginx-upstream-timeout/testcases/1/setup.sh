#!/usr/bin/env bash
set -euo pipefail

rm -f /etc/nginx/sites-enabled/default
mkdir -p /srv/runbooks /var/log/nginx

cat <<'EOF' > /etc/nginx/sites-available/reports
server {
    listen 127.0.0.1:8080;
    server_name localhost;

    access_log /var/log/nginx/reports-access.log;
    error_log /var/log/nginx/error.log warn;

    location / {
        proxy_pass http://reports:8080;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;

        proxy_connect_timeout 1s;
        proxy_send_timeout 1s;
        proxy_read_timeout 1s;
    }
}
EOF

ln -sf /etc/nginx/sites-available/reports /etc/nginx/sites-enabled/reports

cat <<'EOF' > /srv/runbooks/timeout-incident.md
# INC-1114: Daily Report Endpoint Returning 504 Gateway Timeout

- **Symptom:** `GET http://127.0.0.1:8080/api/reports/daily` fails after ~1 second with `504 Gateway Timeout`, while `/healthz` succeeds immediately.
- **Expected Upstream Latency:** The `reports-engine` sidecar at `reports:8080` takes ~2.2s to aggregate daily rows (p99 up to 8s).
- **Policy:** Set `proxy_read_timeout` to at least `10s` (e.g., `15s` or `30s`) and keep `proxy_connect_timeout` / `proxy_send_timeout` healthy.
EOF
