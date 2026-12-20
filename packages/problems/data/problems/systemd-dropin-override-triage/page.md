# Problem Statement

Package-managed service **`api-worker.service`** (**`/usr/lib/systemd/system/api-worker.service`**) is crash-looping, leaving the host in a `degraded` state. Diagnose the failures and remediate the service strictly via a `systemd` drop-in override.

# Requirements

- Create a drop-in override under **`/etc/systemd/system/api-worker.service.d/`** (e.g., `override.conf`) configuring:
  - `Environment="API_WORKER_MODE=production"`
  - `LimitNOFILE=` at least **`4096`**
  - `MemoryMax=` at least **`128M`** (or `infinity`)
  - `ExecStartPre=` ensuring directory **`/run/api-worker`** exists
- Reload `systemd` (`NeedDaemonReload=no`) and restart **`api-worker.service`** so it is **`active`**.
- **`GET http://127.0.0.1:9200/health`** must return JSON with `"status": "healthy"` and `"mode": "production"`, and `systemd` system state must return to **`running`**.

# Notes

- Do **not** modify `/usr/lib/systemd/system/api-worker.service` (SHA-256 verified) and do **not** place a full replacement unit at `/etc/systemd/system/api-worker.service`.
