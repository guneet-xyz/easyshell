# Problem Statement

Run a detached Podman container named **`web-edge`** serving static HTML from **`/srv/web-content/index.html`** read-only on **`127.0.0.1:8088`** using the locally cached `nginx:1.27-alpine` image.

# Requirements

- Launch detached container **`web-edge`** from image **`nginx:1.27-alpine`** with:
  - Port mapping **`127.0.0.1:8088:80`**
  - Read-only bind mount **`/srv/web-content`** → **`/usr/share/nginx/html`** (`:ro`)
  - Environment variable **`ENV_TIER=prod`**
- **`GET http://127.0.0.1:8088/`** must return **`<h1>EasyShell Edge Prod</h1>`**.

# Environment

- Airgapped VM with **`docker.io/library/nginx:1.27-alpine`** pre-loaded in local Podman storage; use `--pull=never`.
