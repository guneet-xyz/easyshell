# Problem Statement

Service unit **`/etc/systemd/system/metrics-collector.service`** (for **`/usr/local/bin/metrics-collector`**, service user **`metrics`**, working directory **`/var/lib/metrics-collector`**) fails to start and is not enabled. Diagnose and fix the unit, enable it, and verify health and crash recovery.

# Requirements

- Repair **`/etc/systemd/system/metrics-collector.service`** with:
  - `User=metrics`
  - `WorkingDirectory=/var/lib/metrics-collector`
  - `ExecStart=/usr/local/bin/metrics-collector --port 9108`
  - `Restart=on-failure` (with a short `RestartSec=`, e.g., `2`, for fast recovery)
  - `[Install]` containing `WantedBy=multi-user.target`
- Reload `systemd` daemon state (`NeedDaemonReload=no`), and ensure **`metrics-collector.service`** is both **`active`** and **`enabled`**.
- **`GET http://127.0.0.1:9108/health`** must return JSON with `"status": "ok"` and `"user": "metrics"`, and `systemd` must automatically restart the service and restore `/health` within 8 seconds after a crash.
