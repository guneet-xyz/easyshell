# Problem Statement

Recurring Kubernetes maintenance tasks such as database dumps and configuration snapshots combine a **`CronJob`** (`batch/v1`) with a **`PersistentVolumeClaim`** (`v1`) so backup artifacts survive after each Job Pod terminates.

Your airgapped `k3s` cluster includes the **`local-path`** default StorageClass (`WaitForFirstConsumer` binding mode, meaning a PVC transitions to `Bound` as soon as a Pod mounts it) and pre-loaded local image **`busybox:1.36`**.

Create namespace **`backups`**, provision PVC **`backup-pvc`**, and create CronJob **`nightly-backup`** writing a marker file to **`/data/backup.ok`**. Make all changes in the live cluster, then click **Evaluate Environment**.

# Requirements

1. **Namespace**:
   - Create namespace **`backups`**.
2. **PersistentVolumeClaim `backup-pvc`**:
   - Namespace: **`backups`**
   - Access mode: **`ReadWriteOnce`**
   - Storage request: **`100Mi`**
   - StorageClass: default (`local-path` — omit `storageClassName` or set `local-path`).
3. **CronJob `nightly-backup`**:
   - Namespace: **`backups`**
   - Schedule: **`"*/15 * * * *"`**
   - `concurrencyPolicy: Forbid`
   - `successfulJobsHistoryLimit: 3`
   - `jobTemplate.spec.backoffLimit: 2`
   - Pod template uses **`restartPolicy: OnFailure`** (or `Never`) and container image **`busybox:1.36`** with **`imagePullPolicy: Never`**.
   - Mounts **`backup-pvc`** at **`/data`**.
   - Writes a non-empty backup marker file at **`/data/backup.ok`** and exits `0`.

# Verification Checklist

Before evaluating, test your CronJob manually by spawning a one-off Job from it:

- `kubectl get pvc,cronjob -n backups`
- `kubectl create job test-run --from=cronjob/nightly-backup -n backups`
- `kubectl wait --for=condition=complete job/test-run -n backups --timeout=45s`
- `kubectl get pvc backup-pvc -n backups` (confirm `Bound`)
- `kubectl delete job test-run -n backups`
