# Problem Statement

The local health-checking script `/usr/local/bin/verify-targets.sh` is failing against the local metrics application. Three things are broken across name resolution and `/etc/healthcheck/targets.conf`: the `metrics.local` alias in `/etc/hosts` points to a wrong IP address, and `/etc/healthcheck/targets.conf` points to the wrong port and HTTP path.

Your job is to probe the live service with `ss`, `nc`, and `curl`, repair `/etc/hosts` and `/etc/healthcheck/targets.conf`, run `/usr/local/bin/verify-targets.sh`, and write its passing output to `/var/log/healthcheck/result.txt`. Make all changes inside the live container, then click **Evaluate Environment** to grade your work.

# Requirements

1. **Diagnose the live service**:
   - Use `ss -tlnp` to discover which loopback port the local metrics app is listening on.
   - Probe the listening port with `nc -zv` and `curl -i` to confirm the live health endpoint path.
2. **Fix `/etc/hosts`**:
   - Remove the wrong `198.51.100.77` entry for `metrics.local` and map `metrics.local` to `127.0.0.1`.
   - _Note_: Edit `/etc/hosts` in place (e.g., `cat tmp > /etc/hosts` or `cp tmp /etc/hosts`) because `/etc/hosts` is bind-mounted in containers.
3. **Fix `/etc/healthcheck/targets.conf`**:
   - Keep `TARGET_HOST=metrics.local`.
   - Set `TARGET_PORT` and `TARGET_PATH` to the live listening port and working health endpoint.
4. **Run and record the health check**:
   - Execute `/usr/local/bin/verify-targets.sh` and save its passing output to `/var/log/healthcheck/result.txt`.

# Verification Checklist

Before evaluating, verify your setup interactively:

- `getent hosts metrics.local`
- `cat /etc/healthcheck/targets.conf`
- `/usr/local/bin/verify-targets.sh`
- `cat /var/log/healthcheck/result.txt`
