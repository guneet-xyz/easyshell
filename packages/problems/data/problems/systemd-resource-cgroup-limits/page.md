# Problem Statement

Background service **`batch-indexer.service`** (**`/etc/systemd/system/batch-indexer.service`**) is running completely unconfined. Apply `systemd` cgroup v2 resource caps and process sandboxing (directly or via a drop-in) and verify live kernel enforcement.

# Requirements

- Configure **`batch-indexer.service`** with:
  - `MemoryMax=96M` (`100663296` bytes)
  - `CPUQuota=50%` (`500ms`)
  - `TasksMax=32`
  - `PrivateTmp=yes`
  - `NoNewPrivileges=yes`
- Reload `systemd` (`NeedDaemonReload=no`) and restart **`batch-indexer.service`** so it remains **`enabled`** and **`active`**.
- Verify live confinement: the service's cgroup v2 enforces `memory.max=100663296` and `pids.max=32`, the process has `NoNewPrivs=1`, and **`GET http://127.0.0.1:9310/health`** returns healthy JSON with `"no_new_privs": 1`.
