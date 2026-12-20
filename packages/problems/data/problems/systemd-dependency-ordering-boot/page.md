# Problem Statement

**`kv-store.service`** (`127.0.0.1:9401`, ~1.2s warmup, supports `READY=1` over `NOTIFY_SOCKET`) uses `Type=simple`, causing **`order-api.service`** (`127.0.0.1:9402`) to start too early and fail. Fix both units for deterministic dependency and readiness ordering.

# Requirements

- Update **`/etc/systemd/system/kv-store.service`** to use **`Type=notify`**.
- Update **`/etc/systemd/system/order-api.service`** to declare:
  - `After=kv-store.service`
  - `Requires=kv-store.service`
  - `PartOf=kv-store.service`
- Reload `systemd` (`NeedDaemonReload=no`) and ensure both **`kv-store.service`** and **`order-api.service`** are **`enabled`** and **`active`**.
- Starting **`order-api.service`** from a cold state (both units stopped) must pull in `kv-store.service`, wait for readiness, start `order-api.service` with zero restarts, and serve **`GET http://127.0.0.1:9402/health`** returning `"status": "ok"` and `"upstream": "ok"`.
