# Problem Statement

A custom local inventory service (`/usr/local/bin/inventory-daemon`) is down after a failed maintenance window. It uses:

- Configuration: `/etc/inventory/daemon.conf`
- Runtime/lock directory: `/run/inventory`
- Log directory & file: `/var/log/inventory/daemon.log`
- Preflight helper script: `/usr/local/lib/inventory/preflight-check.sh`
- Dedicated service user: `invsvc`

Four separate defects are preventing the daemon from starting cleanly. Diagnose and repair all four defects, launch `/usr/local/bin/inventory-daemon` as user `invsvc`, and verify its health endpoint at `http://127.0.0.1:18080/health`. Make all fixes directly inside the live container, then click **Evaluate Environment** to grade your work.

# Requirements

1. **Diagnose and repair all four defects**:
   - Fix the invalid configuration value in `/etc/inventory/daemon.conf` so the daemon listens on `127.0.0.1` port `18080`.
   - Remove the stale lockfile preventing startup under `/run/inventory/`.
   - Fix ownership on `/var/log/inventory` (and `/var/log/inventory/daemon.log`) so user `invsvc` can write logs.
   - Restore the executable permission bit on `/usr/local/lib/inventory/preflight-check.sh`.
2. **Start `/usr/local/bin/inventory-daemon` as user `invsvc`**:
   - Run the daemon cleanly as `invsvc` (not `root`)—either via `sudo -u invsvc /usr/local/bin/inventory-daemon --daemon` or detached in the background.
   - Ensure `/run/inventory/daemon.lock` holds the live daemon PID and `/var/log/inventory/daemon.log` records startup.
3. **Verify the health endpoint**:
   - Confirm `curl -fsS http://127.0.0.1:18080/health` returns HTTP `200` with JSON body `{"status":"ok"}`.

# Verification Checklist

Before evaluating, you can verify your setup interactively:

- `cat /etc/inventory/daemon.conf`
- `ls -la /run/inventory /var/log/inventory /usr/local/lib/inventory/preflight-check.sh`
- `ps -eo pid,user,args | grep inventory-daemon`
- `ss -tlnp | grep 18080`
- `curl -fsS -i http://127.0.0.1:18080/health`
