# Problem Statement

An internal observability daemon has been deployed on this Linux VM at `/usr/local/bin/metrics-collector`, along with its service account `metrics` and working directory `/var/lib/metrics-collector` (containing `config.json`).

Someone drafted `/etc/systemd/system/metrics-collector.service`, but the unit fails to start and is not enabled for boot. Diagnose every defect using `systemctl` and `journalctl`, repair the unit file, reload systemd, and bring the service up cleanly. Make all changes inside the live VM, then click **Evaluate Environment** to grade your work.

# Requirements

1. **Diagnose and repair `/etc/systemd/system/metrics-collector.service`**:
   - Run as the dedicated `metrics` user (`User=metrics`).
   - Set `WorkingDirectory=/var/lib/metrics-collector` so the daemon can read `./config.json`.
   - Point `ExecStart=` to `/usr/local/bin/metrics-collector --port 9108`.
   - Configure automatic crash recovery with `Restart=on-failure` (and a short `RestartSec=`, e.g. `RestartSec=2`).
   - Keep `[Install]` with `WantedBy=multi-user.target`.
2. **Reload, enable, and start the service**:
   - Run `systemctl daemon-reload` so PID 1 `systemd` loads your updated unit.
   - Enable and start `metrics-collector.service` (`systemctl enable --now metrics-collector.service`).
3. **Confirm live health and restart resilience**:
   - Confirm `http://127.0.0.1:9108/health` returns JSON with `"status": "ok"` and `"user": "metrics"`.
   - Confirm systemd automatically restarts the daemon if its main process crashes.

# Verification Checklist

Before evaluating, you can inspect the live service state:

- `systemctl status metrics-collector.service`
- `systemctl is-enabled metrics-collector.service`
- `journalctl -u metrics-collector.service --no-pager`
- `curl -s http://127.0.0.1:9108/health | jq .`
