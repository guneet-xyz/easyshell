import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "k8s-exec-tcp-probes-and-events"

const config: ProblemConfig = {
  id: 188,
  slug: SLUG,
  title: "Repair Failing tcpSocket Readiness and exec Liveness Probes",
  description:
    "Deployment tcp-worker in namespace probes-lab (nginx:1.27-alpine) fails readiness because tcpSocket checks port 8081 instead of 80, and crashes repeatedly because its exec livenessProbe checks /tmp/healthy which container startup never creates. Fix the tcpSocket readinessProbe to port 80, preserve both probe types, ensure startup creates /tmp/healthy, and confirm Ready=True with 0 restarts and HTTP 200.",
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
