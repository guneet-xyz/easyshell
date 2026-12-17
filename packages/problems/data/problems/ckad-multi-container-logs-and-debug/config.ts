import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "ckad-multi-container-logs-and-debug"

const config: ProblemConfig = {
  id: 175,
  slug: SLUG,
  title: "Debug a Multi-Container Deployment via Container Logs",
  description:
    "Multi-container Deployment order-processor (proxy + worker) in namespace triage is failing because worker cannot find QUEUE_MODE=active in ConfigMap processor-cfg. Inspect container logs with kubectl logs -c worker, fix ConfigMap processor-cfg, restart the Deployment, and verify both containers Ready with worker logging WORKER_READY mode=active.",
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
  tags: ["ckad", "kubernetes", "logs", "troubleshooting"],
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `set -e
export KUBECONFIG=/etc/rancher/k3s/k3s.yaml
kubectl patch configmap processor-cfg -n triage --type merge -p '{"data":{"QUEUE_MODE":"active"}}'
kubectl rollout restart deployment/order-processor -n triage
kubectl rollout status deployment/order-processor -n triage --timeout=60s`,
    },
    {
      // Trap: patches ConfigMap processor-cfg without restarting Deployment order-processor (envFrom stays stale!)
      testcase: "all",
      pass: false,
      input: `set -e
export KUBECONFIG=/etc/rancher/k3s/k3s.yaml
kubectl patch configmap processor-cfg -n triage --type merge -p '{"data":{"QUEUE_MODE":"active"}}'`,
    },
  ],
}

export default config
