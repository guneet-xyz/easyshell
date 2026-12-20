# Problem Statement

**INC-1203**: Scheduled sync script **`/usr/local/bin/sync-inventory.sh`** is failing with **`401 Unauthorized`** against **`api:4000`** after a bearer token rotation, and **`/etc/inventory/api.env`** has world-readable permissions. Rotate the secret, harden file permissions, and complete a live sync.

# Requirements

- Update **`API_TOKEN`** in **`/etc/inventory/api.env`** to the exact rotated token stored in **`/etc/inventory/new-token.secret`**, keeping **`API_URL=http://api:4000/v1/sync`** unchanged.
- Set ownership of **`/etc/inventory/api.env`** to **`root:root`** and mode to **`0600`**.
- Run **`/usr/local/bin/sync-inventory.sh`** so it succeeds (`exit 0`), delivers `/etc/inventory/payload.json` to `api:4000`, and records an HTTP `200` (`status=200` / `"status":"synced"`) entry as the latest line in **`/var/log/inventory-sync.log`**.
