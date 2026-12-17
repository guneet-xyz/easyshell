# Problem Statement

An internal background indexing daemon (`batch-indexer.service`, unit at `/etc/systemd/system/batch-indexer.service`) is already running on this Linux VM, but it was deployed completely unconfined — with no memory cap, no CPU quota, no task limit, shared `/tmp`, and unrestricted privilege escalation.

Confine and harden `batch-indexer.service` using real PID 1 `systemd` cgroup v2 resource limits and sandboxing directives (either by editing `/etc/systemd/system/batch-indexer.service` directly or via a drop-in under `/etc/systemd/system/batch-indexer.service.d/`). Make all changes inside the live VM, then click **Evaluate Environment** to grade your work.

# Requirements

1. **Apply cgroup v2 resource limits to `batch-indexer.service`**:
   - `MemoryMax=96M` (`100663296` bytes)
   - `CPUQuota=50%` (`CPUQuotaPerSecUSec=500ms`)
   - `TasksMax=32`
2. **Apply systemd process sandboxing directives**:
   - `PrivateTmp=yes`
   - `NoNewPrivileges=yes`
3. **Reload, restart, and verify live enforcement**:
   - Run `systemctl daemon-reload` and `systemctl restart batch-indexer.service`.
   - Ensure `batch-indexer.service` remains `enabled` and `active`.
   - Confirm the running cgroup under `/sys/fs/cgroup` enforces `memory.max=100663296` and `pids.max=32`, and `http://127.0.0.1:9310/health` returns healthy JSON with `"no_new_privs": 1`.

# Verification Checklist

Before evaluating, you can inspect both systemd properties and the live kernel cgroup v2 files:

- `systemctl show -p MemoryMax,CPUQuotaPerSecUSec,TasksMax,PrivateTmp,NoNewPrivileges,ControlGroup batch-indexer.service`
- `CG=$(systemctl show -p ControlGroup --value batch-indexer.service) && cat /sys/fs/cgroup${CG}/memory.max /sys/fs/cgroup${CG}/pids.max`
- `curl -fsS http://127.0.0.1:9310/health | jq .`
