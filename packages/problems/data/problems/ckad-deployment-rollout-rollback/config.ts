import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "ckad-deployment-rollout-rollback"

const config: ProblemConfig = {
  id: 172,
  slug: SLUG,
  title: "Diagnose and Roll Back a Stalled Deployment Rollout",
  description:
    "Deployment storefront in namespace release is stuck mid-rollout on a broken revision 2 (maxSurge=1, maxUnavailable=0). Diagnose with kubectl rollout status and rollout history, roll back or repair it to healthy nginx:1.27-alpine with 3 ready replicas, preserve the zero-downtime RollingUpdate strategy, and verify live HTTP 200.",
  difficulty: "easy",
  runtime: "k8s-cluster",
  terminal_mode: "pty",
  grading_mode: "live_verify",
  resource_limits: {
    memory_mb: 1024,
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
kubectl rollout undo deployment/storefront -n release
kubectl rollout status deployment/storefront -n release --timeout=60s`,
    },
    {
      // Trap: scales down to 1 replica without rolling back or fixing the broken revision 2 image
      testcase: "all",
      pass: false,
      input: `set -e
export KUBECONFIG=/etc/rancher/k3s/k3s.yaml
kubectl scale deployment/storefront -n release --replicas=1`,
    },
  ],
}

export default config
