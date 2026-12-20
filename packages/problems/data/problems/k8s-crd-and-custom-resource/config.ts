import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "k8s-crd-and-custom-resource"

const config: ProblemConfig = {
  id: 190,
  slug: SLUG,
  title: "Create Custom Resources from a CRD and Export a Sorted Report",
  description:
    "Inspect the pre-installed backups.platform.easyshell.dev/v1 CRD, create Backup custom resources db-nightly and redis-hourly in namespace platform matching its OpenAPI schema, and export a sorted summary report to /root/cr-report.txt.",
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
  tags: ["ckad", "kubernetes", "operations", "storage"],
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `set -e
export KUBECONFIG=/etc/rancher/k3s/k3s.yaml
cat <<'EOF' | kubectl apply -f -
apiVersion: platform.easyshell.dev/v1
kind: Backup
metadata:
  name: db-nightly
  namespace: platform
spec:
  target: postgres-primary
  retentionDays: 14
  schedule: "0 2 * * *"
---
apiVersion: platform.easyshell.dev/v1
kind: Backup
metadata:
  name: redis-hourly
  namespace: platform
spec:
  target: redis-cache
  retentionDays: 3
  schedule: "0 * * * *"
EOF
kubectl get backups.platform.easyshell.dev -n platform -o jsonpath='{range .items[*]}{.metadata.name}{" "}{.spec.target}{" "}{.spec.retentionDays}{"\\n"}{end}' | sort > /root/cr-report.txt`,
    },
    {
      // Trap: writes fake /root/cr-report.txt with both entries but only creates db-nightly in cluster (redis-hourly missing)
      testcase: "all",
      pass: false,
      input: `set -e
export KUBECONFIG=/etc/rancher/k3s/k3s.yaml
cat <<'EOF' | kubectl apply -f -
apiVersion: platform.easyshell.dev/v1
kind: Backup
metadata:
  name: db-nightly
  namespace: platform
spec:
  target: postgres-primary
  retentionDays: 14
  schedule: "0 2 * * *"
EOF
printf 'db-nightly postgres-primary 14\nredis-hourly redis-cache 3\n' > /root/cr-report.txt`,
    },
  ],
}

export default config
