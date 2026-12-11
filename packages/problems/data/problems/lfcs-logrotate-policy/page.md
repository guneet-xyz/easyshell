# Problem Statement

The `payments-api` service writes logs to `/var/log/payments-api/api.log` and `/var/log/payments-api/worker.log`, and the directory currently has no log rotation policy configured.

Author a `logrotate` configuration file at `/etc/logrotate.d/payments-api`, verify its syntax using debug mode (`logrotate -d`), and execute a forced rotation (`logrotate -f`) to confirm the logs rotate and recreate with the required permissions. Make all changes directly inside the live container, then click **Evaluate Environment** to grade your work.

# Requirements

1. **Create `/etc/logrotate.d/payments-api`** (owned `root:root`, mode `0644`) targeting `/var/log/payments-api/*.log` with all of the following directives:
   - `daily`
   - `rotate 14`
   - `compress`
   - `delaycompress`
   - `missingok`
   - `notifempty`
   - `create 0640 payments adm`
2. **Validate the configuration**:
   - Ensure `logrotate -d /etc/logrotate.d/payments-api` exits cleanly with no errors.
3. **Run a forced rotation**:
   - Execute `logrotate -f /etc/logrotate.d/payments-api` so both `api.log` and `worker.log` are rotated to `.log.1` (left uncompressed on the first rotation by `delaycompress`) and fresh `api.log` and `worker.log` files are created with mode `0640` and ownership `payments:adm`.

# Verification Checklist

Before evaluating, you can verify your setup interactively:

- `cat /etc/logrotate.d/payments-api`
- `logrotate -d /etc/logrotate.d/payments-api`
- `ls -la /var/log/payments-api/`
