#!/usr/bin/env bash
set -euo pipefail

mkdir -p /etc/app
rm -f /etc/app/service.conf /etc/app/service.conf.bak

cat <<'EOF' > /etc/app/service.conf
# Production service configuration
# TODO: clean up before deployment

[service]
name = orders-api
# old port setting
port = 3000
host = 0.0.0.0
# duplicate port entry left from staging
port = 3000
log_level = debug
tls_enabled = false
workers = 4
# duplicate log_level
log_level = debug

# Deprecated settings below - remove entire section
[legacy]
compat_mode = true
fallback_port = 8080
EOF
