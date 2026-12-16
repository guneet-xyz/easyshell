#!/usr/bin/env bash
set -euo pipefail

mkdir -p /etc/inventory /srv/runbooks /var/log

cat <<'EOF' > /etc/inventory/api.env
API_URL=http://api:4000/v1/sync
API_TOKEN=inv_old_expired_0000111122223333
EOF
chown root:root /etc/inventory/api.env
chmod 0644 /etc/inventory/api.env

cat <<'EOF' > /etc/inventory/new-token.secret
inv_live_9f8e7d6c5b4a3210fedcba9876543210
EOF
chown root:root /etc/inventory/new-token.secret
chmod 0600 /etc/inventory/new-token.secret

cat <<'EOF' > /etc/inventory/payload.json
{
  "host": "prod-node-01",
  "region": "us-east-1",
  "items": [
    { "sku": "srv-web-01", "count": 4 },
    { "sku": "srv-db-01", "count": 2 }
  ]
}
EOF
chown root:root /etc/inventory/payload.json
chmod 0644 /etc/inventory/payload.json

cat <<'EOF' > /usr/local/bin/sync-inventory.sh
#!/usr/bin/env bash
set -euo pipefail

ENV_FILE="/etc/inventory/api.env"
PAYLOAD_FILE="/etc/inventory/payload.json"
LOG_FILE="/var/log/inventory-sync.log"

if [ ! -f "$ENV_FILE" ]; then
  echo "Missing $ENV_FILE" >&2
  exit 1
fi

# shellcheck disable=SC1090
. "$ENV_FILE"

resp_file="$(mktemp)"
trap 'rm -f "$resp_file"' EXIT

http_code="$(curl -sS --max-time 5 \
  -X POST \
  -H "Authorization: Bearer ${API_TOKEN}" \
  -H "Content-Type: application/json" \
  --data-binary "@${PAYLOAD_FILE}" \
  -o "$resp_file" \
  -w '%{http_code}' \
  "$API_URL")"

body="$(tr -d '\r\n' < "$resp_file")"
printf '%s status=%s body=%s\n' "$(date -u +%FT%TZ)" "$http_code" "$body" >> "$LOG_FILE"

if [ "$http_code" != "200" ]; then
  echo "Inventory sync failed with HTTP ${http_code}: ${body}" >&2
  exit 1
fi

echo "Inventory sync succeeded: ${body}"
EOF
chmod 0755 /usr/local/bin/sync-inventory.sh

cat <<'EOF' > /srv/runbooks/token-rotation-incident.md
# INC-1203: Scheduled Inventory Sync Failing with 401 Unauthorized

- **Symptom:** `/usr/local/bin/sync-inventory.sh` fails with HTTP `401 Unauthorized` (see `/var/log/inventory-sync.log`).
- **Context:** Security rotated the `inventory-api` bearer token. The newly provisioned credential was delivered to `/etc/inventory/new-token.secret`.
- **Remediation:**
  1. Update `API_TOKEN` in `/etc/inventory/api.env` to match `/etc/inventory/new-token.secret` (preserve `API_URL=http://api:4000/v1/sync`).
  2. Fix the overly permissive permissions on `/etc/inventory/api.env` to `0600` (`root:root`).
  3. Run `/usr/local/bin/sync-inventory.sh` to verify an authenticated `200 OK` sync against `api:4000`.
EOF
