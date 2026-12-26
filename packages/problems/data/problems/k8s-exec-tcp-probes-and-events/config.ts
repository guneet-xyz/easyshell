import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "k8s-exec-tcp-probes-and-events"

const config: ProblemConfig = {
  id: 188,
  slug: SLUG,
  title: "Repair Failing tcpSocket Readiness and exec Liveness Probes",
  description:
    "Fix a worker that keeps restarting and is never ready, without removing its probes.",
  difficulty: "hard",
  runtime: "k8s-cluster",
  terminal_mode: "pty",
  grading_mode: "live_verify",
  resource_limits: {
    memory_mb: 768,
    cpus: 2,
    network_mode: "none",
    timeout_ms: 90_000,
  },
  tags: ["ckad", "kubernetes", "troubleshooting", "services"],
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `set -e
export KUBECONFIG=/etc/rancher/k3s/k3s.yaml
kubectl patch deployment tcp-worker -n probes-lab --type='json' -p='[
  {"op":"replace","path":"/spec/template/spec/containers/0/readinessProbe/tcpSocket/port","value":80},
  {"op":"add","path":"/spec/template/spec/containers/0/command","value":["sh","-c","touch /tmp/healthy && exec nginx -g \\"daemon off;\\""]}
]'
kubectl rollout status deployment/tcp-worker -n probes-lab --timeout=60s`,
    },
    {
      // Trap: deletes both probes so the Pod looks Ready without preserving tcpSocket + exec probes
      testcase: "all",
      pass: false,
      input: `set -e
export KUBECONFIG=/etc/rancher/k3s/k3s.yaml
kubectl patch deployment tcp-worker -n probes-lab --type='json' -p='[
  {"op":"remove","path":"/spec/template/spec/containers/0/readinessProbe"},
  {"op":"remove","path":"/spec/template/spec/containers/0/livenessProbe"}
]'
kubectl rollout status deployment/tcp-worker -n probes-lab --timeout=60s`,
    },
  ],
}

export default config
