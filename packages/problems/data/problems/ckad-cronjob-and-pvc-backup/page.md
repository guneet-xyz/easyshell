# Problem Statement

Create a persistent backup workload in namespace **`backups`** by provisioning a `PersistentVolumeClaim` and a `CronJob` that writes a non-empty backup marker file to persistent storage.

# Requirements

- Create namespace **`backups`**.
- Create PersistentVolumeClaim **`backup-pvc`** in **`backups`**:
  - Access mode: **`ReadWriteOnce`**
  - Storage request: **`100Mi`**
  - StorageClass: default (**`local-path`**, or omit `storageClassName`)
- Create CronJob **`nightly-backup`** in **`backups`**:
  - `schedule`: **`"*/15 * * * *"`**
  - `concurrencyPolicy`: **`Forbid`**
  - `successfulJobsHistoryLimit`: **`3`**
  - `jobTemplate.spec.backoffLimit`: **`2`**
  - Pod template: `restartPolicy` **`OnFailure`** (or `Never`), container image **`busybox:1.36`**, mounts **`backup-pvc`** at **`/data`**, writes a non-empty file at **`/data/backup.ok`**, and exits `0`.
- A manually triggered Job from `cronjob/nightly-backup` must complete cleanly, leaving **`backup-pvc`** `Bound` with `/data/backup.ok` persisted.

# Environment

- Airgapped cluster with pre-loaded `busybox:1.36` (**`imagePullPolicy: Never`**) and default `local-path` StorageClass (`WaitForFirstConsumer`).
