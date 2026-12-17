# Problem Statement

This airgapped VM has **Podman** installed with `nginx:1.27-alpine` pre-loaded in local container storage (no internet access is required). Static HTML content for an edge site is located at `/srv/web-content/index.html`.

Run a detached Podman container named **`web-edge`** that serves `/srv/web-content` read-only on `127.0.0.1:8088` with the `ENV_TIER=prod` environment variable set. Make all changes in the live VM, then click **Evaluate Environment**.

# Requirements

1. **Verify the pre-cached offline image**:
   - Confirm `docker.io/library/nginx:1.27-alpine` is listed in `podman images`.
2. **Launch detached container `web-edge`**:
   - Name: `web-edge`
   - Image: `nginx:1.27-alpine` (use `--pull=never` for offline safety)
   - Port publish: `127.0.0.1:8088:80`
   - Bind mount: `/srv/web-content:/usr/share/nginx/html:ro,Z` (must be **read-only**, `:ro`)
   - Environment variable: `ENV_TIER=prod`
3. **Verify live HTTP delivery**:
   - Confirm `curl http://127.0.0.1:8088/` returns `<h1>EasyShell Edge Prod</h1>`.

# Verification Checklist

Before evaluating, inspect the container and test the HTTP endpoint:

- `podman ps`
- `podman inspect web-edge --format '{{.State.Status}} {{.Mounts}}'`
- `curl -fsS http://127.0.0.1:8088/`
