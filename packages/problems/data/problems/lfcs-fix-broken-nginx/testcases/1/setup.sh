#!/usr/bin/env bash
set -euo pipefail

mkdir -p /var/www/app
printf 'ok\n' > /var/www/app/health
chmod 0755 /var/www/app
chmod 0644 /var/www/app/health

rm -f /etc/nginx/sites-enabled/default
rm -f /etc/nginx/sites-enabled/app.conf

cat <<'EOF' > /etc/nginx/sites-available/app.conf
server {
    listen 8081;
    server_name localhost

    root /var/www/wrong;

    location / {
        try_files $uri $uri/ =404;
    }
}
EOF
