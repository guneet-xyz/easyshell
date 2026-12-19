# Problem Statement

Deploy a multi-container Pod named **`web-bundle`** in namespace **`app-design`** where an init container generates HTML into a shared **`emptyDir`** volume served by Nginx and readable by a BusyBox sidecar.

# Requirements

- Create namespace **`app-design`** and Pod **`web-bundle`** sharing one `emptyDir` volume across all three containers:
  - **Init container** (`busybox:1.36`): mounts the volume at **`/work`**, writes HTML containing **`Init Ready CKAD`** to **`/work/index.html`**, and exits `0`.
  - **Web container** (`nginx:1.27-alpine`, port **`80`**): mounts the same volume at **`/usr/share/nginx/html`** and serves `index.html` over HTTP on port `80`.
  - **Sidecar container** (`busybox:1.36`): mounts the same volume (e.g., **`/work`**) and remains `Running` and `Ready` with access to `index.html`.
- Both main containers must reach `Running` and `Ready` (`2/2`).

# Environment

- Airgapped cluster with pre-loaded images (`busybox:1.36`, `nginx:1.27-alpine`, `alpine:3.21`): set **`imagePullPolicy: Never`** on every container.
