# Problem Statement

Create a hardened ServiceAccount **`edge-sa`** and Pod **`edge-pod`** in namespace **`hardened`** that disables automatic ServiceAccount token mounting, enforces group ownership on an `emptyDir` volume, runs non-root, and grants only `NET_BIND_SERVICE`.

# Requirements

- Create namespace **`hardened`** and ServiceAccount **`edge-sa`** with **`automountServiceAccountToken: false`**.
- Create a running Pod **`edge-pod`** in **`hardened`** using **`serviceAccountName: edge-sa`** and image **`alpine:3.21`** or **`busybox:1.36`**:
  - Pod-level `securityContext.fsGroup: 2000` with an `emptyDir` volume mounted at **`/data`**.
  - Container runs with **`runAsUser: 1000`**.
  - Container `securityContext.capabilities` sets **`drop: ["ALL"]`** and **`add: ["NET_BIND_SERVICE"]`**.
  - No ServiceAccount token is mounted at `/var/run/secrets/kubernetes.io/serviceaccount/token`.

# Environment

- Airgapped single-node `k3s` cluster with pre-loaded images (`busybox:1.36`, `nginx:1.27-alpine`, `alpine:3.21`); set **`imagePullPolicy: Never`** on every container.
