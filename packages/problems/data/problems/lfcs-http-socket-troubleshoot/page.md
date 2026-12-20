# Problem Statement

Health check **`/usr/local/bin/verify-targets.sh`** fails against the local metrics service because **`metrics.local`** in **`/etc/hosts`** points to a wrong IP and **`/etc/healthcheck/targets.conf`** has the wrong port and path. Diagnose the live service, fix both files, and record the passing check.

# Requirements

- Discover the loopback port and working HTTP health path of the running local metrics application.
- Update **`/etc/hosts`** to remove the stale **`198.51.100.77`** entry and map **`metrics.local`** to **`127.0.0.1`**.
- Update **`/etc/healthcheck/targets.conf`** keeping **`TARGET_HOST=metrics.local`** and setting **`TARGET_PORT`** and **`TARGET_PATH`** to the live service port and health endpoint.
- Run **`/usr/local/bin/verify-targets.sh`** (must succeed) and write its passing output to **`/var/log/healthcheck/result.txt`**.

# Notes

- In containers, `/etc/hosts` is bind-mounted; edit it in place rather than replacing it via atomic rename.
