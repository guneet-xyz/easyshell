# Problem Statement

The cluster has a pre-installed CustomResourceDefinition **`backups.platform.easyshell.dev`** (`v1`, kind **`Backup`**, namespaced) and namespace **`platform`**. Create two valid `Backup` custom resources in **`platform`** and write a sorted summary report to **`/root/cr-report.txt`**.

# Requirements

- Inspect CRD **`backups.platform.easyshell.dev`** (`v1`) and create two **`Backup`** objects in namespace **`platform`**:
  - **`db-nightly`**: `spec.target: "postgres-primary"`, `spec.retentionDays: 14` (integer), `spec.schedule: "0 2 * * *"`.
  - **`redis-hourly`**: `spec.target: "redis-cache"`, `spec.retentionDays: 3` (integer), `spec.schedule: "0 * * * *"`.
- Keep only those two `Backup` objects in namespace **`platform`**.
- Write **`/root/cr-report.txt`** with one line per `Backup` formatted as `<name> <target> <retentionDays>`, sorted alphabetically by resource name:
  - `db-nightly postgres-primary 14`
  - `redis-hourly redis-cache 3`

# Environment

- Airgapped single-node `k3s` cluster with pre-loaded images (`busybox:1.36`, `nginx:1.27-alpine`, `alpine:3.21`); set **`imagePullPolicy: Never`** if running pods.
