# Problem Statement

A package-managed daemon (`api-worker.service`, installed at `/usr/lib/systemd/system/api-worker.service`) is crash-looping on this Linux VM and has left the system in a `degraded` state.

Because `/usr/lib/systemd/system/api-worker.service` is owned by the vendor package and overwritten on upgrades, you must **not** modify `/usr/lib/systemd/system/api-worker.service` (and must not replace the entire unit at `/etc/systemd/system/api-worker.service`). Diagnose every failure from `journalctl -u api-worker.service` and fix the service strictly via a systemd **drop-in override** under `/etc/systemd/system/api-worker.service.d/override.conf`. Make all changes inside the live VM, then click **Evaluate Environment** to grade your work.

# Requirements

1. **Leave the vendor unit untouched**:
   - Do **not** edit `/usr/lib/systemd/system/api-worker.service` (its SHA-256 checksum is verified).
   - Do **not** create a full unit override at `/etc/systemd/system/api-worker.service`.
2. **Create a systemd drop-in override at `/etc/systemd/system/api-worker.service.d/override.conf`**:
   - Set `Environment="API_WORKER_MODE=production"`.
   - Raise `LimitNOFILE=` to at least `4096`.
   - Raise `MemoryMax=` to at least `128M` (or `infinity`).
   - Add an `ExecStartPre=` directive that ensures `/run/api-worker` exists (e.g., `ExecStartPre=/bin/mkdir -p /run/api-worker`).
3. **Reload, restart, and verify**:
   - Run `systemctl daemon-reload` and `systemctl restart api-worker.service`.
   - Confirm `api-worker.service` is `active`, `http://127.0.0.1:9200/health` returns healthy JSON (`"status": "healthy"`), and `systemctl is-system-running` returns `running`.

# Verification Checklist

Before evaluating, you can inspect the effective drop-in configuration and live health:

- `systemctl status api-worker.service --no-pager`
- `journalctl -u api-worker.service --no-pager`
- `systemctl cat api-worker.service`
- `systemctl show -p DropInPaths,LimitNOFILE,MemoryMax,Environment,ExecStartPre api-worker.service`
- `curl -s http://127.0.0.1:9200/health | jq .`
- `systemctl is-system-running`
