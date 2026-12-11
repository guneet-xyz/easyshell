#!/usr/bin/env bash
set -euo pipefail

if ! getent group adm >/dev/null 2>&1; then
  groupadd adm
fi
if ! id -u payments >/dev/null 2>&1; then
  useradd -r -M -g adm -s /usr/sbin/nologin payments
fi

rm -rf /var/log/payments-api /etc/logrotate.d/payments-api
mkdir -p /var/log/payments-api
chown root:adm /var/log/payments-api
chmod 0755 /var/log/payments-api

cat <<'EOF' > /var/log/payments-api/api.log
2026-12-10T23:55:01Z INFO POST /v1/charges 200 18ms
2026-12-10T23:56:14Z INFO GET /v1/health 200 2ms
2026-12-10T23:58:42Z WARN retrying settlement batch=901
EOF

cat <<'EOF' > /var/log/payments-api/worker.log
2026-12-10T23:55:10Z INFO dequeued job=4412
2026-12-10T23:57:03Z INFO completed job=4412 duration=310ms
EOF

chown payments:adm /var/log/payments-api/api.log /var/log/payments-api/worker.log
chmod 0640 /var/log/payments-api/api.log /var/log/payments-api/worker.log
