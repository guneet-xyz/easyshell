# Problem Statement

An internal observability agent has been installed at `/usr/local/bin/metrics-agent` alongside its dedicated service account `metrics` and state directory `/var/lib/metrics-agent`.

Author a production-ready systemd service unit file at `/etc/systemd/system/metrics-agent.service`, enable it so it starts automatically on boot with `multi-user.target`, and validate it cleanly with `systemd-analyze verify`. Make all changes directly inside the live container, then click **Evaluate Environment** to grade your work.

# Requirements

1. **Create `/etc/systemd/system/metrics-agent.service`**:
   - **`[Unit]` section**:
     - Include a non-empty `Description=`.
     - Include `After=network-online.target`.
   - **`[Service]` section**:
     - `User=metrics`
     - `WorkingDirectory=/var/lib/metrics-agent`
     - `ExecStart=/usr/local/bin/metrics-agent --port 9105`
     - `Restart=on-failure`
     - `RestartSec=5`
   - **`[Install]` section**:
     - `WantedBy=multi-user.target`
2. **Enable the service unit**:
   - Ensure `/etc/systemd/system/multi-user.target.wants/metrics-agent.service` is a symbolic link pointing to `/etc/systemd/system/metrics-agent.service` (using `systemctl enable metrics-agent.service` or `ln -s`).
3. **Validate unit syntax**:
   - Confirm `systemd-analyze verify /etc/systemd/system/metrics-agent.service` exits with status `0` and no errors.

# Verification Checklist

Before evaluating, you can verify your setup interactively:

- `cat /etc/systemd/system/metrics-agent.service`
- `ls -l /etc/systemd/system/multi-user.target.wants/metrics-agent.service`
- `systemd-analyze verify /etc/systemd/system/metrics-agent.service`
