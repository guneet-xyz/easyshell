#!/usr/bin/env bash
set -euo pipefail

nginx </dev/null >/dev/null 2>&1

for _ in $(seq 1 30); do
  if ss -tln | grep -Eq '127\.0\.0\.1:8080[[:space:]]'; then
    break
  fi
  sleep 0.1
done

# Seed an initial failing 403 request into the access log
curl -s --max-time 2 -H "Host: portal.internal" http://127.0.0.1:8080/api/profile >/dev/null 2>&1 || true
