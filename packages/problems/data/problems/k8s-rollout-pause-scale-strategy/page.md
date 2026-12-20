# Problem Statement

Namespace **`deploy-ops`** contains Deployment **`portal`** running two **`nginx:1.27-alpine`** replicas with a **`Recreate`** rollout strategy. Reconfigure **`portal`** for zero-downtime rolling updates, scale it out, and complete a recorded rollout.

# Requirements

- Update Deployment **`portal`** in namespace **`deploy-ops`** so `spec.strategy.type` is **`RollingUpdate`** with **`maxSurge: 1`** and **`maxUnavailable: 0`**.
- Scale Deployment **`portal`** to **`4`** replicas while keeping container image **`nginx:1.27-alpine`** (`imagePullPolicy: Never`).
- Set environment variable **`RELEASE_CHANNEL=stable`** on the **`portal`** container template.
- Set annotation **`kubernetes.io/change-cause`** to **`enable-rolling-stable`** on Deployment **`portal`**.
- Ensure Deployment **`portal`** is unpaused (`spec.paused` unset or `false`) and reaches **`4/4`** ready, updated, and available replicas.

# Environment

- Airgapped cluster with pre-loaded images (`busybox:1.36`, `nginx:1.27-alpine`, `alpine:3.21`): set **`imagePullPolicy: Never`** on every container.
