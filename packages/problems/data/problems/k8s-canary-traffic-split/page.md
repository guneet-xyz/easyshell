# Problem Statement

Namespace **`release-canary`** runs a stable Deployment **`checkout-stable`** (`4` replicas, labels `app=checkout, track=stable`, serving `v1-stable`) behind Service **`checkout-svc`** (selector `app=checkout`). Add a canary Deployment to split live traffic ~80/20 across five total Pods.

# Requirements

- Keep Deployment **`checkout-stable`** (`4/4` ready replicas) and Service **`checkout-svc`** (selector `app=checkout`) intact.
- Create Deployment **`checkout-canary`** in namespace **`release-canary`** with **`1`** replica using **`nginx:1.27-alpine`** on port **`80`**.
- Label `checkout-canary` Pods with **`app=checkout`** and **`track=canary`** so `checkout-svc` includes them alongside `checkout-stable`.
- Configure `checkout-canary` to serve HTTP `200` containing **`v2-canary`** at `/`.
- Ensure **`checkout-svc`** exposes **`5`** ready Endpoints serving both `v1-stable` and `v2-canary`.

# Environment

- Airgapped cluster with pre-loaded images (`busybox:1.36`, `nginx:1.27-alpine`, `alpine:3.21`): set **`imagePullPolicy: Never`** on every container.
