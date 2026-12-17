import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "ckad-cronjob-and-pvc-backup"

const config: ProblemConfig = {
  id: 171,
  slug: SLUG,
  title: "Scheduled CronJob Writing to a PersistentVolumeClaim",
  description:
    "In namespace backups, provision a 100Mi ReadWriteOnce PersistentVolumeClaim named backup-pvc (using the default local-path StorageClass) and a CronJob named nightly-backup (schedule '*/15 * * * *', concurrencyPolicy: Forbid, successfulJobsHistoryLimit: 3, backoffLimit: 2) running busybox:1.36 (imagePullPolicy: Never) to write /data/backup.ok.",
  difficulty: "medium",
  runtime: "k8s-cluster",
  terminal_mode: "pty",
  grading_mode: "live_verify",
  resource_limits: {
    memory_mb: 768,
    cpus: 2,
    network_mode: "none",
    timeout_ms: 90_000,
  },
  tags: ["ckad", "kubernetes", "storage", "scheduling"],
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `set -e
export KUBECONFIG=/etc/rancher/k3s/k3s.yaml
kubectl create namespace backups --dry-run=client -o yaml | kubectl apply -f -
cat <<'EOF' | kubectl apply -f -
apiVersion: v1
kind: PersistentVolumeClaim
metadata:
  name: backup-pvc
  namespace: backups
spec:
  accessModes:
    - ReadWriteOnce
  resources:
    requests:
      storage: 100Mi
---
apiVersion: batch/v1
kind: CronJob
metadata:
  name: nightly-backup
  namespace: backups
spec:
  schedule: "*/15 * * * *"
  concurrencyPolicy: Forbid
  successfulJobsHistoryLimit: 3
  jobTemplate:
    spec:
      backoffLimit: 2
      template:
        spec:
          restartPolicy: OnFailure
          volumes:
            - name: backup-storage
              persistentVolumeClaim:
                claimName: backup-pvc
          containers:
            - name: backup
              image: busybox:1.36
              imagePullPolicy: Never
              command:
                - sh
                - -c
                - date -u > /data/backup.ok && echo "BACKUP_OK" >> /data/backup.ok
              volumeMounts:
                - name: backup-storage
                  mountPath: /data
EOF`,
    },
    {
      // Trap: wrong concurrencyPolicy (Allow) and ephemeral emptyDir instead of PersistentVolumeClaim backup-pvc
      testcase: "all",
      pass: false,
      input: `set -e
export KUBECONFIG=/etc/rancher/k3s/k3s.yaml
kubectl create namespace backups --dry-run=client -o yaml | kubectl apply -f -
cat <<'EOF' | kubectl apply -f -
apiVersion: batch/v1
kind: CronJob
metadata:
  name: nightly-backup
  namespace: backups
spec:
  schedule: "*/15 * * * *"
  concurrencyPolicy: Allow
  successfulJobsHistoryLimit: 3
  jobTemplate:
    spec:
      backoffLimit: 2
      template:
        spec:
          restartPolicy: OnFailure
          volumes:
            - name: backup-storage
              emptyDir: {}
          containers:
            - name: backup
              image: busybox:1.36
              imagePullPolicy: Never
              command: ["sh", "-c", "echo BACKUP_OK > /data/backup.ok"]
              volumeMounts:
                - name: backup-storage
                  mountPath: /data
EOF`,
    },
  ],
}

export default config
