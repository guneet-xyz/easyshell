# Problem Statement

A two-service stack is deployed on this Linux VM:

- **`kv-store.service`** (`/etc/systemd/system/kv-store.service`, running `/usr/local/bin/kv-store --port 9401`): takes ~1.2 seconds to warm up its index before binding `127.0.0.1:9401`, and supports `systemd` readiness notification (`READY=1` over `NOTIFY_SOCKET`).
- **`order-api.service`** (`/etc/systemd/system/order-api.service`, running `/usr/local/bin/order-api --port 9402`): immediately probes `http://127.0.0.1:9401/health` on startup and exits with an error if `kv-store` is not already accepting requests.

Because `kv-store.service` uses `Type=simple` and `order-api.service` declares no ordering or dependency on `kv-store.service`, `order-api.service` races ahead at boot and crashes. Fix both units so `systemd` guarantees `kv-store` is bound and ready before starting `order-api`. Make all changes inside the live VM, then click **Evaluate Environment** to grade your work.

# Requirements

1. **Configure readiness notification on `/etc/systemd/system/kv-store.service`**:
   - Change `Type=simple` to `Type=notify` so `systemd` waits for `kv-store` to send `READY=1` over `NOTIFY_SOCKET` before considering it started.
2. **Configure dependency & ordering on `/etc/systemd/system/order-api.service`**:
   - Add `After=kv-store.service`
   - Add `Requires=kv-store.service`
   - Add `PartOf=kv-store.service`
3. **Reload, enable, and verify deterministic startup**:
   - Run `systemctl daemon-reload`.
   - Ensure both `kv-store.service` and `order-api.service` are `enabled`.
   - Confirm that running `systemctl stop order-api.service kv-store.service && systemctl start order-api.service` starts `kv-store.service` first, waits until it is ready, and brings up `order-api.service` cleanly on the first attempt with `http://127.0.0.1:9402/health` returning `"status": "ok"` and `"upstream": "ok"`.

# Verification Checklist

Before evaluating, test a real cold start of `order-api.service`:

- `systemctl show -p Type kv-store.service`
- `systemctl show -p After,Requires,PartOf order-api.service`
- `systemctl stop order-api.service kv-store.service && systemctl start order-api.service`
- `systemctl status kv-store.service order-api.service --no-pager`
- `curl -fsS http://127.0.0.1:9402/health | jq .`
