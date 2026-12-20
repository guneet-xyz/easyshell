# Problem Statement

Deploy three independent instances of **`/usr/local/bin/shard-worker`** on ports **`8101`**, **`8102`**, and **`8103`** using a single parameterized `systemd` template unit at **`/etc/systemd/system/shard-worker@.service`**.

# Requirements

- Create **`/etc/systemd/system/shard-worker@.service`** (do **not** create hardcoded per-instance files such as `shard-worker@8101.service` or `shard-worker-8101.service`):
  - `[Unit]` with a non-empty `Description=`
  - `[Service]` with `ExecStart=/usr/local/bin/shard-worker --port %i --data-dir /var/lib/shard-worker/%i`, per-instance `/var/lib/shard-worker/%i` directory creation (`StateDirectory=shard-worker/%i` or `ExecStartPre`), and `Restart=on-failure` (with a short `RestartSec=`)
  - `[Install]` with `WantedBy=multi-user.target`
- Ensure the template passes `systemd` verification, reload `systemd` (`NeedDaemonReload=no`), and enable and start **`shard-worker@8101.service`**, **`shard-worker@8102.service`**, and **`shard-worker@8103.service`**.
- **`http://127.0.0.1:{8101,8102,8103}/status`** must return HTTP `200` JSON with distinct PIDs and matching shard/port/data-dir values, with **`/var/lib/shard-worker/<port>/shard.json`** created for each shard.
