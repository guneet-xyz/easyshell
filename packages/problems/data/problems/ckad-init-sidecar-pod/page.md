# Problem Statement

In Kubernetes application design, **init containers** prepare files or configuration before the main workload starts, while **sidecar containers** run alongside the main container and share ephemeral storage via an `emptyDir` volume.

Your cluster runs 100% airgapped with pre-loaded local images (`busybox:1.36`, `nginx:1.27-alpine`, `alpine:3.21`). Always set **`imagePullPolicy: Never`** so `kubelet` uses the local images without attempting external pulls.

Create namespace **`app-design`** and deploy a multi-container Pod named **`web-bundle`** that uses a shared `emptyDir` volume across an init container, an Nginx web container, and a BusyBox sidecar container. Make your changes in the live cluster, then click **Evaluate Environment**.

# Requirements

1. **Namespace & Pod**:
   - Create namespace **`app-design`**.
   - Create Pod **`web-bundle`** in namespace **`app-design`**.
2. **Shared `emptyDir` volume**:
   - Define an `emptyDir: {}` volume on the Pod and mount it in all three containers.
3. **Init container**:
   - Uses image **`busybox:1.36`** with **`imagePullPolicy: Never`**.
   - Mounts the shared `emptyDir` volume at **`/work`**.
   - Writes HTML containing **`Init Ready CKAD`** (for example `<h1>Init Ready CKAD</h1>`) to **`/work/index.html`** and exits `0`.
4. **Main Nginx container**:
   - Uses image **`nginx:1.27-alpine`** with **`imagePullPolicy: Never`**.
   - Exposes `containerPort: 80`.
   - Mounts the same shared `emptyDir` volume at **`/usr/share/nginx/html`**.
5. **Sidecar container**:
   - Uses image **`busybox:1.36`** with **`imagePullPolicy: Never`**.
   - Mounts the same shared `emptyDir` volume at **`/work`**.
   - Stays running (`Running` / `Ready`) reading `/work/index.html` or writing a periodic heartbeat (e.g., `while true; do cat /work/index.html >/dev/null; sleep 10; done`).

# Verification Checklist

Before evaluating, confirm the Pod status and live HTTP response:

- `kubectl get pod web-bundle -n app-design -o wide`
- `POD_IP=$(kubectl get pod web-bundle -n app-design -o jsonpath='{.status.podIP}')`
- `curl -fsS "http://${POD_IP}:80/"`
- `kubectl exec -n app-design web-bundle -c sidecar -- cat /work/index.html`
