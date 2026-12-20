# Problem Statement

Namespace **`team-alpha`** lacks resource governance and contains Deployment **`alpha-web`** (`nginx:1.27-alpine`, `replicas: 2`) blocked by oversized resource specifications. Configure namespace-level defaults and quotas, then repair **`alpha-web`** so both replicas run cleanly under quota.

# Requirements

- Create `LimitRange` **`default-limits`** in namespace **`team-alpha`** for `type: Container` with:
  - `default`: **`cpu: 200m`**, **`memory: 128Mi`**
  - `defaultRequest`: **`cpu: 100m`**, **`memory: 64Mi`**
- Create `ResourceQuota` **`team-quota`** in namespace **`team-alpha`** with hard limits: **`pods: "6"`**, **`requests.cpu: "1"`**, **`requests.memory: "512Mi"`**, **`limits.cpu: "2"`**, and **`limits.memory: "1Gi"`**.
- Repair Deployment **`alpha-web`** (keeping `nginx:1.27-alpine`, `imagePullPolicy: Never`, `replicas: 2`) so its Pods inherit defaults or satisfy **`team-quota`**, reaching **`2/2`** Ready with **`0`** restarts and HTTP **`200`**.

# Environment

- Airgapped cluster with pre-loaded images (`busybox:1.36`, `nginx:1.27-alpine`, `alpine:3.21`): set **`imagePullPolicy: Never`** on every container.
