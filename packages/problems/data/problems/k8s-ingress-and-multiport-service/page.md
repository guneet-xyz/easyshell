# Problem Statement

Namespace **`edge-routing`** contains pre-staged Deployments **`api-backend`** (`app=api`, port `80`) and **`web-backend`** (`app=web`, port `80`). Expose both workloads with Services, add an `ExternalName` alias, and configure host/path-based **`Ingress`** routing.

# Requirements

- In namespace **`edge-routing`**, create:
  - Multi-port `ClusterIP` Service **`api-svc`** selecting **`app=api`** with named TCP ports **`http`** (`80 -> 80`) and **`metrics`** (`9090 -> 80`).
  - `ClusterIP` Service **`web-svc`** selecting **`app=web`** exposing TCP port **`80 -> 80`**.
  - `ExternalName` Service **`legacy-db`** pointing to **`db.internal.local`**.
  - `networking.k8s.io/v1` Ingress **`shop-ingress`** for host **`shop.easyshell.local`** using **`pathType: Prefix`**:
    - **`/api`** → **`api-svc`** port **`80`**
    - **`/web`** → **`web-svc`** port **`80`**

# Environment

- Airgapped single-node `k3s` cluster with pre-loaded images (`busybox:1.36`, `nginx:1.27-alpine`, `alpine:3.21`); set **`imagePullPolicy: Never`** if creating pods.
