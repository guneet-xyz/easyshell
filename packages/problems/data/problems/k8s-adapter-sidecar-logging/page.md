# Problem Statement

Standardize web access logs using the Kubernetes adapter pattern by deploying a two-container Pod named **`web-adapter`** in namespace **`logging`** where a sidecar streams transformed Nginx access logs to stdout.

# Requirements

- Create namespace **`logging`** and Pod **`web-adapter`** with **no `initContainers`** and **two containers** sharing one `emptyDir` volume mounted at **`/var/log/nginx`**:
  - **Main container** (`nginx:1.27-alpine`, port **`80`**): serves HTTP on port `80` and writes access logs to `/var/log/nginx/access.log` on the shared volume.
  - **Adapter container** named **`adapter`** (`alpine:3.21`): continuously tails `/var/log/nginx/access.log` and prints each access log line to stdout prefixed with **`ADAPTER:`**.
- Both containers must stay `Running` and `Ready` (`2/2`), and live HTTP requests to the Pod on port `80` must appear promptly in `adapter` container logs with the `ADAPTER:` prefix.

# Environment

- Airgapped cluster with pre-loaded images (`busybox:1.36`, `nginx:1.27-alpine`, `alpine:3.21`): set **`imagePullPolicy: Never`** on every container.
