# Problem Statement

Namespace **`release`** contains Deployment **`storefront`** and Service **`storefront-svc`**, where a faulty revision 2 rollout is stuck. Diagnose the failure and restore **`storefront`** to a healthy zero-downtime rollout.

# Requirements

- Roll back or repair Deployment **`storefront`** in namespace **`release`** so all containers run **`nginx:1.27-alpine`** (`imagePullPolicy: Never`) without crashing.
- Ensure Deployment **`storefront`** reaches a complete rollout with **`replicas: 3`** (`3/3` ready, updated, and available replicas) and zero unhealthy surge pods remaining.
- Preserve the zero-downtime strategy: `strategy.type: RollingUpdate`, **`maxSurge: 1`**, and **`maxUnavailable: 0`**.
- Confirm Service **`storefront-svc`** (`:80`) in namespace **`release`** returns HTTP **`200`** containing **`Storefront v1 Live`**.
