# Problem Statement

Your storage team deployed a shard worker binary at `/usr/local/bin/shard-worker` that accepts `--port <PORT>` and `--data-dir <DIR>`, requires its data directory to exist before starting, writes `<DIR>/shard.json`, and serves live shard metadata at `http://127.0.0.1:<PORT>/status`.

Instead of maintaining copy-pasted unit files for every shard, author a single parameterized **systemd template unit** at `/etc/systemd/system/shard-worker@.service` and run three independent shard instances on ports `8101`, `8102`, and `8103`. Make all changes inside the live VM, then click **Evaluate Environment** to grade your work.

# Requirements

1. **Author a single template unit at `/etc/systemd/system/shard-worker@.service`**:
   - Do **not** create hardcoded per-instance files (such as `shard-worker@8101.service` or `shard-worker-8101.service`).
   - `[Unit]` with a non-empty `Description=` (e.g., `Description=Shard Worker Instance %i`).
   - `[Service]` with:
     - `ExecStart=/usr/local/bin/shard-worker --port %i --data-dir /var/lib/shard-worker/%i`
     - Per-instance directory creation via `StateDirectory=shard-worker/%i` (or `ExecStartPre=/bin/mkdir -p /var/lib/shard-worker/%i`)
     - `Restart=on-failure` (and a short `RestartSec=`, e.g. `RestartSec=2`)
   - `[Install]` with `WantedBy=multi-user.target`.
2. **Validate, reload, enable, and start all 3 instances**:
   - Confirm `systemd-analyze verify /etc/systemd/system/shard-worker@.service` passes cleanly.
   - Run `systemctl daemon-reload`.
   - Enable and start `shard-worker@8101.service`, `shard-worker@8102.service`, and `shard-worker@8103.service`.
3. **Verify isolated live endpoints and state directories**:
   - Confirm `http://127.0.0.1:8101/status`, `8102`, and `8103` each return HTTP `200` JSON with distinct PIDs, matching `shard`/`port` values, and matching `/var/lib/shard-worker/<PORT>` data directories.

# Verification Checklist

Before evaluating, inspect your template instances and live endpoints:

- `systemd-analyze verify /etc/systemd/system/shard-worker@.service`
- `systemctl status 'shard-worker@*.service' --no-pager`
- `systemctl show -p FragmentPath shard-worker@8101.service shard-worker@8102.service shard-worker@8103.service`
- `for p in 8101 8102 8103; do curl -fsS "http://127.0.0.1:${p}/status" | jq .; done`
