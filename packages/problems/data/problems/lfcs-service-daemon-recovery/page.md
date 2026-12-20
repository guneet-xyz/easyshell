# Problem Statement

Local service **`/usr/local/bin/inventory-daemon`** (service user **`invsvc`**) fails to start due to four separate defects across its config, lockfile, log directory, and preflight helper. Repair all four defects and bring the service online on **`127.0.0.1:18080`**.

# Requirements

- Repair all four startup defects:
  - Configure **`/etc/inventory/daemon.conf`** with **`PORT=18080`** so the daemon listens on `127.0.0.1:18080`.
  - Remove the stale lockfile **`/run/inventory/daemon.lock`**.
  - Set ownership of **`/var/log/inventory`** and **`/var/log/inventory/daemon.log`** to **`invsvc`**.
  - Make **`/usr/local/lib/inventory/preflight-check.sh`** executable by **`invsvc`**.
- Start **`/usr/local/bin/inventory-daemon`** running as user **`invsvc`** (not `root`) so **`/run/inventory/daemon.lock`** holds the live PID and **`/var/log/inventory/daemon.log`** logs startup on `127.0.0.1:18080`.
- **`GET http://127.0.0.1:18080/health`** must return HTTP **`200`** with JSON **`{"status":"ok"}`**.
