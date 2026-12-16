# Problem Statement

You have been paged for **INC-1203**: the host's scheduled inventory sync script `/usr/local/bin/sync-inventory.sh` started failing with **`401 Unauthorized`** right after a security token rotation.

During triage, you also notice a compliance finding: `/etc/inventory/api.env` currently has world-readable `0644` permissions. The rotated bearer token has already been delivered to `/etc/inventory/new-token.secret`. Update `/etc/inventory/api.env`, lock down its file permissions to `0600`, and run `/usr/local/bin/sync-inventory.sh` so the isolated `inventory-api` service at `api:4000` receives an authenticated `POST /v1/sync`.

Make all changes inside the live container, then click **Evaluate Environment** to grade your work.

# Requirements

1. **Diagnose the `401 Unauthorized` failure**:
   - Inspect `/var/log/inventory-sync.log`, `/usr/local/bin/sync-inventory.sh`, and `/etc/inventory/api.env`.
2. **Rotate the API token**:
   - Replace `API_TOKEN` in `/etc/inventory/api.env` with the exact token stored in `/etc/inventory/new-token.secret`.
   - Keep `API_URL=http://api:4000/v1/sync` unchanged.
3. **Harden secret file permissions**:
   - Ensure `/etc/inventory/api.env` is owned by `root:root` with mode **`0600`**.
4. **Execute and verify the live sync**:
   - Run `/usr/local/bin/sync-inventory.sh` and confirm it exits `0`, logs `status=200` / `"status":"synced"` to `/var/log/inventory-sync.log`, and delivers `/etc/inventory/payload.json` to `api:4000`.

# Verification Checklist

- `cat /var/log/inventory-sync.log`
- `stat -c '%U:%G %a %n' /etc/inventory/api.env`
- `/usr/local/bin/sync-inventory.sh`
- `tail -n 3 /var/log/inventory-sync.log`
