# Problem Statement

Namespace **`troubleshoot`** contains two unhealthy Deployments: **`mem-worker`** is repeatedly **`OOMKilled`** while allocating roughly 24 MiB of memory, and **`cpu-api`** is stuck **`Pending`** due to an unschedulable CPU request. Right-size both workloads so they run cleanly.

# Requirements

- Update Deployment **`mem-worker`** in namespace **`troubleshoot`** so its container memory limit is between **`64Mi`** and **`256Mi`** inclusive (with `requests.memory <= limits.memory`), preserving its **`alpine:3.21`** image (`imagePullPolicy: Never`) and memory-allocating workload.
- Update Deployment **`cpu-api`** in namespace **`troubleshoot`** so its container CPU request is explicitly set to **`<= 250m`** (keeping `nginx:1.27-alpine` with `imagePullPolicy: Never`).
- Ensure both **`mem-worker`** and **`cpu-api`** complete rollout at **`1/1`** Ready with **`0`** container restarts on their active Pods, and **`cpu-api`** returns HTTP **`200`**.

# Environment

- Airgapped cluster with pre-loaded images (`busybox:1.36`, `nginx:1.27-alpine`, `alpine:3.21`): set **`imagePullPolicy: Never`** on every container.
