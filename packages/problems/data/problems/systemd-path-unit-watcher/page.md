# Problem Statement

HTTP router **`app-router.service`** (`127.0.0.1:9500`, serving **`/routes`** from **`/etc/app-router/routes.conf`**) supports zero-downtime `SIGHUP` reloads via **`/usr/local/bin/reload-router`**. Automate reloads with a `systemd.path` watcher whenever `routes.conf` changes.

# Requirements

- Create **`/etc/systemd/system/app-router-reload.service`** with `[Unit]` `Description=` and `[Service]` setting **`Type=oneshot`** and **`ExecStart=/usr/local/bin/reload-router`**.
- Create **`/etc/systemd/system/app-router-reload.path`** with `[Unit]` `Description=`, `[Path]` setting **`PathModified=/etc/app-router/routes.conf`**, and `[Install]` with **`WantedBy=multi-user.target`**.
- Ensure both units pass `systemd` verification, reload `systemd` (`NeedDaemonReload=no`), keep **`app-router.service`** active, and ensure **`app-router-reload.path`** is **`enabled`** and **`active`**.
- Modifying `/etc/app-router/routes.conf` must automatically trigger `app-router-reload.service` (logged in journald) and update **`GET http://127.0.0.1:9500/routes`** without changing `app-router.service`'s PID.
