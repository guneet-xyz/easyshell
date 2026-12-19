# Problem Statement

Deployment **`health-api`** (`nginx:1.27-alpine`, port `80`) in namespace **`observability`** is failing readiness checks and restarting due to misconfigured probes. Repair its probes and add a startup probe so the workload runs cleanly.

# Requirements

- Update Deployment **`health-api`** in namespace **`observability`**:
  - **`readinessProbe`**: `httpGet` with **`path: /`** and **`port: 80`**.
  - **`livenessProbe`**: `httpGet` with **`path: /`** and **`port: 80`**.
  - **`startupProbe`**: add `httpGet` with **`path: /`** and **`port: 80`**.
- Wait for the rollout to finish so the active Pod (`app=health-api`) is `Running` and `Ready` (`1/1`) with **`0` restarts** and serves HTTP **`200`** on port `80`.
