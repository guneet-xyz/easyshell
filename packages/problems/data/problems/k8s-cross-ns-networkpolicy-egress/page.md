# Problem Statement

Four namespaces are pre-staged: **`frontend`** (label `tier=frontend`, Pod **`ui`**, `role=ui`), **`app-tier`** (Pod **`api`**, `app=api`, Service **`api-svc:80`**), **`data-tier`** (label `tier=data`, Pod **`db`**, `app=db`, Service **`db-svc:80`**), and **`untrusted`** (label `tier=untrusted`, Pod **`intruder`**). Restrict both ingress and egress for **`api`** with a cross-namespace `NetworkPolicy`.

# Requirements

- Create NetworkPolicy **`api-netpol`** in namespace **`app-tier`** selecting pods with **`app: api`** and enforcing both **`Ingress`** and **`Egress`**:
  - **Ingress**: allow TCP port **`80`** **only** from pods labeled **`role=ui`** inside namespaces labeled **`tier=frontend`**.
  - **Egress**: allow **only** CoreDNS (`UDP` and `TCP` port **`53`** to namespace `kube-system`) and TCP port **`80`** to pods labeled **`app=db`** inside namespaces labeled **`tier=data`**.
- Keep all pre-staged pods running: `ui -> api-svc` and `api -> db-svc` must succeed while `intruder -> api-svc` and `api -> intruder` are blocked.

# Environment

- Airgapped single-node `k3s` cluster with `kube-router` NetworkPolicy enforcement and pre-loaded images (`imagePullPolicy: Never`).
