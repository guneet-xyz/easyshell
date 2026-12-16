#!/usr/bin/env bash
set -euo pipefail

if ! grep -q 'app\.sre\.internal' /etc/hosts 2>/dev/null; then
  printf '127.0.0.1 app.sre.internal\n' >> /etc/hosts
fi

# Capture the genuine startup failure (key values mismatch) in /var/log/nginx/error.log
nginx -t >/dev/null 2>>/var/log/nginx/error.log || true
