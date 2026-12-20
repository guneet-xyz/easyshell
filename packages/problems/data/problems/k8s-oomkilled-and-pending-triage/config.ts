import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "k8s-oomkilled-and-pending-triage"

const config: ProblemConfig = {
  id: 186,
  slug: SLUG,
  title: "Triage OOMKilled and Pending Deployments by Right-Sizing Resources",
  description:
    "Namespace troubleshoot contains two broken Deployments: mem-worker is repeatedly OOMKilled with an 8Mi memory limit while allocating ~24 MiB, and cpu-api is stuck Pending requesting 64 CPUs. Right-size mem-worker memory limit (64Mi–256Mi) and cpu-api CPU request (<=250m) so both Deployments reach 1/1 Ready with zero restarts.",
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
  tags: ["ckad", "kubernetes", "troubleshooting", "operations"],
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `set -e
export KUBECONFIG=/etc/rancher/k3s/k3s.yaml
kubectl set resources deployment/mem-worker -n troubleshoot --requests=cpu=50m,memory=64Mi --limits=cpu=200m,memory=128Mi
kubectl set resources deployment/cpu-api -n troubleshoot --requests=cpu=100m,memory=32Mi --limits=cpu=250m,memory=128Mi
kubectl rollout status deployment/mem-worker -n troubleshoot --timeout=60s
kubectl rollout status deployment/cpu-api -n troubleshoot --timeout=60s`,
    },
    {
      // Trap: over-provisions mem-worker above 256Mi cap and cpu-api request above 250m cap
      testcase: "all",
      pass: false,
      input: `set -e
export KUBECONFIG=/etc/rancher/k3s/k3s.yaml
kubectl set resources deployment/mem-worker -n troubleshoot --requests=cpu=50m,memory=64Mi --limits=cpu=200m,memory=512Mi
kubectl set resources deployment/cpu-api -n troubleshoot --requests=cpu=500m,memory=32Mi --limits=cpu=500m,memory=128Mi
kubectl rollout status deployment/mem-worker -n troubleshoot --timeout=60s
kubectl rollout status deployment/cpu-api -n troubleshoot --timeout=60s`,
    },
  ],
}

export default config
