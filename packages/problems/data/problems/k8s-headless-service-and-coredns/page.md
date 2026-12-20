# Problem Statement

Deploy a 2-replica **`StatefulSet`** named **`web`** backed by a Headless **`Service`** named **`web-hs`** in namespace **`stateful-net`** so each Pod receives a stable CoreDNS FQDN serving HTTP on port `80`.

# Requirements

- Create namespace **`stateful-net`**.
- Create Headless Service **`web-hs`** in **`stateful-net`**:
  - `clusterIP: None`
  - Port **`80`** (targeting container port `80`)
  - Selector **`app: web-sts`**
- Create StatefulSet **`web`** in **`stateful-net`**:
  - `serviceName: web-hs`, `replicas: 2`, Pod label **`app: web-sts`**
  - Container image **`nginx:1.27-alpine`** listening on port **`80`**
- Both **`web-0`** and **`web-1`** must be `Running` and `Ready`, resolve via CoreDNS at **`web-0.web-hs.stateful-net.svc.cluster.local`** and **`web-1.web-hs.stateful-net.svc.cluster.local`**, and respond with HTTP `200`.

# Environment

- Airgapped single-node `k3s` cluster with pre-loaded images (`busybox:1.36`, `nginx:1.27-alpine`, `alpine:3.21`); set **`imagePullPolicy: Never`** on every container.
