import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "ckad-deployment-rollout-rollback"

const config: ProblemConfig = {
  id: 172,
  slug: SLUG,
  title: "Diagnose and Roll Back a Stalled Deployment Rollout",
  description:
    "Get a storefront stuck halfway through a release healthy again, with no downtime.",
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
