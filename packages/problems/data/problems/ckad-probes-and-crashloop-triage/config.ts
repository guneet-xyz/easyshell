import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "ckad-probes-and-crashloop-triage"

const config: ProblemConfig = {
  id: 174,
  slug: SLUG,
  title: "Triage Failing Liveness & Readiness Probes and Add a Startup Probe",
  description:
    "Deployment health-api in namespace observability is stuck restarting due to misconfigured livenessProbe (port 8080 instead of 80) and readinessProbe (path /nonexistent instead of /). Diagnose with kubectl describe pod and logs, fix both probes to HTTP GET / on port 80, add an HTTP startupProbe, and confirm Ready=True with zero restarts on the new pod.",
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
  tags: ["ckad", "kubernetes", "troubleshooting", "services"],
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `set -e
export KUBECONFIG=/etc/rancher/k3s/k3s.yaml
kubectl patch deployment health-api -n observability --type='json' -p='[
  {"op":"replace","path":"/spec/template/spec/containers/0/livenessProbe/httpGet/port","value":80},
  {"op":"replace","path":"/spec/template/spec/containers/0/livenessProbe/httpGet/path","value":"/"},
  {"op":"replace","path":"/spec/template/spec/containers/0/readinessProbe/httpGet/port","value":80},
  {"op":"replace","path":"/spec/template/spec/containers/0/readinessProbe/httpGet/path","value":"/"},
  {"op":"add","path":"/spec/template/spec/containers/0/startupProbe","value":{"httpGet":{"path":"/","port":80},"periodSeconds":2,"failureThreshold":10}}
]'
kubectl rollout status deployment/health-api -n observability --timeout=60s`,
    },
    {
      // Trap: deletes the failing probes altogether instead of fixing readiness/liveness and adding startupProbe
      testcase: "all",
      pass: false,
      input: `set -e
export KUBECONFIG=/etc/rancher/k3s/k3s.yaml
kubectl patch deployment health-api -n observability --type='json' -p='[
  {"op":"remove","path":"/spec/template/spec/containers/0/livenessProbe"},
  {"op":"remove","path":"/spec/template/spec/containers/0/readinessProbe"}
]'
kubectl rollout status deployment/health-api -n observability --timeout=60s`,
    },
  ],
}

export default config
