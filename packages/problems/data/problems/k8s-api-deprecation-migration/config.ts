import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "k8s-api-deprecation-migration"

const config: ProblemConfig = {
  id: 187,
  slug: SLUG,
  title: "Migrate Deprecated Kubernetes Manifests to Stable API Versions",
  description:
    "Legacy manifests under /opt/manifests/legacy/ target removed beta APIs (extensions/v1beta1 Deployment, batch/v1beta1 CronJob, policy/v1beta1 PodDisruptionBudget) for namespace api-migrate. Migrate all three to apps/v1, batch/v1, and policy/v1 under /opt/manifests/migrated/ and apply them cleanly to the live cluster.",
  difficulty: "easy",
  runtime: "k8s-cluster",
  terminal_mode: "pty",
  grading_mode: "live_verify",
  resource_limits: {
    memory_mb: 768,
    cpus: 2,
    network_mode: "none",
    timeout_ms: 90_000,
  },
  tags: ["ckad", "kubernetes", "operations", "troubleshooting"],
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `set -e
export KUBECONFIG=/etc/rancher/k3s/k3s.yaml
mkdir -p /opt/manifests/migrated
sed 's|^apiVersion: extensions/v1beta1$|apiVersion: apps/v1|' /opt/manifests/legacy/deployment.yaml > /opt/manifests/migrated/deployment.yaml
sed 's|^apiVersion: batch/v1beta1$|apiVersion: batch/v1|' /opt/manifests/legacy/cronjob.yaml > /opt/manifests/migrated/cronjob.yaml
sed 's|^apiVersion: policy/v1beta1$|apiVersion: policy/v1|' /opt/manifests/legacy/pdb.yaml > /opt/manifests/migrated/pdb.yaml
kubectl apply -f /opt/manifests/migrated/
kubectl rollout status deployment/legacy-web -n api-migrate --timeout=60s`,
    },
    {
      // Trap: writes migrated YAML files under /opt/manifests/migrated/ but forgets to apply them to live k3s
      testcase: "all",
      pass: false,
      input: `set -e
export KUBECONFIG=/etc/rancher/k3s/k3s.yaml
mkdir -p /opt/manifests/migrated
sed 's|^apiVersion: extensions/v1beta1$|apiVersion: apps/v1|' /opt/manifests/legacy/deployment.yaml > /opt/manifests/migrated/deployment.yaml
sed 's|^apiVersion: batch/v1beta1$|apiVersion: batch/v1|' /opt/manifests/legacy/cronjob.yaml > /opt/manifests/migrated/cronjob.yaml
sed 's|^apiVersion: policy/v1beta1$|apiVersion: policy/v1|' /opt/manifests/legacy/pdb.yaml > /opt/manifests/migrated/pdb.yaml`,
    },
  ],
}

export default config
