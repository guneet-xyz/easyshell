#!/usr/bin/env bash
set -euo pipefail

mkdir -p /var/www/portal /etc/ssl/certs /etc/ssl/private
printf '<h1>Portal TLS Active</h1>\n' > /var/www/portal/index.html
chmod 0755 /var/www/portal
chmod 0644 /var/www/portal/index.html

rm -f /etc/nginx/sites-enabled/default
rm -f /etc/ssl/certs/portal.crt /etc/ssl/private/portal.key
