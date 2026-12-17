# Problem Statement

A local HTTP routing daemon (`app-router.service`, binary `/usr/local/bin/app-router`) is already running on `127.0.0.1:9500`, serving the routes loaded from `/etc/app-router/routes.conf` at `GET /routes`. It supports zero-downtime graceful reloads on `SIGHUP`, wrapped by the helper script `/usr/local/bin/reload-router`.

Automate configuration reloads natively with `systemd.path` so that whenever `/etc/app-router/routes.conf` is modified and saved, PID 1 `systemd` immediately triggers `app-router-reload.service` without manual intervention. Make all changes inside the live VM, then click **Evaluate Environment** to grade your work.

# Requirements

1. **Create `/etc/systemd/system/app-router-reload.service`**:
   - `[Unit]` with a non-empty `Description=`.
   - `[Service]` with `Type=oneshot` and `ExecStart=/usr/local/bin/reload-router`.
2. **Create `/etc/systemd/system/app-router-reload.path`**:
   - `[Unit]` with a non-empty `Description=`.
   - `[Path]` with `PathModified=/etc/app-router/routes.conf`.
   - `[Install]` with `WantedBy=multi-user.target`.
3. **Validate, reload, and activate the `.path` unit**:
   - Confirm `systemd-analyze verify /etc/systemd/system/app-router-reload.path /etc/systemd/system/app-router-reload.service` passes cleanly.
   - Run `systemctl daemon-reload`.
   - Enable and start `app-router-reload.path` (`systemctl enable --now app-router-reload.path`).
4. **Verify live automatic reload**:
   - Keep `app-router.service` active and confirm that modifying `/etc/app-router/routes.conf` automatically triggers `app-router-reload.service` (visible in `journalctl -u app-router-reload.service`) and updates `http://127.0.0.1:9500/routes` without restarting the `app-router` PID.

# Verification Checklist

Before evaluating, test your path watcher live:

- `systemd-analyze verify /etc/systemd/system/app-router-reload.path /etc/systemd/system/app-router-reload.service`
- `systemctl status app-router-reload.path app-router.service --no-pager`
- `systemctl show -p Paths app-router-reload.path`
- `curl -fsS http://127.0.0.1:9500/routes | jq .`
- `journalctl -u app-router-reload.service --no-pager`
