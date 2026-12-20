# Problem Statement

Configure on-demand `systemd` socket activation for **`/usr/local/bin/echo-healthd`** (which expects `LISTEN_FDS=1`) so `systemd` owns **`127.0.0.1:9300`** and spawns **`echo-healthd.service`** automatically when a client connects.

# Requirements

- Create **`/etc/systemd/system/echo-healthd.socket`** with `[Unit]` `Description=`, `[Socket]` setting **`ListenStream=127.0.0.1:9300`** and **`Accept=no`**, and `[Install]` with **`WantedBy=sockets.target`**.
- Create **`/etc/systemd/system/echo-healthd.service`** with `[Unit]` `Description=`, **`Requires=echo-healthd.socket`**, and **`After=echo-healthd.socket`**, plus `[Service]` **`ExecStart=/usr/local/bin/echo-healthd`**.
- Ensure both units pass `systemd` verification and are reloaded (`NeedDaemonReload=no`).
- Enable and start **only** **`echo-healthd.socket`** (do **not** enable `echo-healthd.service`).
- Requesting **`http://127.0.0.1:9300/health`** while `echo-healthd.service` is stopped must wake the service on demand, transition it to **`active`**, and return HTTP **`200`** JSON with `"socket_activated": true`.
