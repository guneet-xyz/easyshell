# Problem Statement

Expose pre-staged archive content at **`/srv/k8s-pv/ledger/index.html`** on the cluster node through static Kubernetes storage by binding a `Retain`-policy `PersistentVolume` to a `PersistentVolumeClaim` and serving it via Nginx in namespace **`finance`**.

# Requirements

- Create static `PersistentVolume` **`ledger-pv`**: capacity **`200Mi`**, access mode **`ReadWriteOnce`**, `storageClassName: manual`, `persistentVolumeReclaimPolicy: Retain`, and `hostPath.path: /srv/k8s-pv/ledger`.
- Create namespace **`finance`** and `PersistentVolumeClaim` **`ledger-pvc`** requesting **`200Mi`** with `ReadWriteOnce` and `storageClassName: manual` so it binds (`Bound`) directly to **`ledger-pv`**.
- Create Deployment **`ledger-web`** in namespace **`finance`** using **`nginx:1.27-alpine`** on port **`80`**, mounting **`ledger-pvc`** at **`/usr/share/nginx/html`**.
- Ensure at least one `ledger-web` Pod is Ready and serves the pre-staged `index.html` with HTTP `200`.

# Environment

- Airgapped cluster with pre-loaded images (`busybox:1.36`, `nginx:1.27-alpine`, `alpine:3.21`): set **`imagePullPolicy: Never`** on every container.
