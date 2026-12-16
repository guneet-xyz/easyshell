#!/usr/bin/env bash
set -euo pipefail

nginx </dev/null >/dev/null 2>&1

for _ in $(seq 1 30); do
  if ss -tln | grep -Eq '127\.0\.0\.1:8080[[:space:]]'; then
    break
  fi
  sleep 0.1
done

# Seed a genuine 504 upstream timed out entry in /var/log/nginx/error.log (~1s)
curl -s --max-time 3 http://127.0.0.1:8080/api/reports/daily >/dev/null 2>&1 || true
