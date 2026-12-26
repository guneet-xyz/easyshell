import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "k8s-rollout-pause-scale-strategy"

const config: ProblemConfig = {
  id: 185,
  slug: SLUG,
  title: "Switch Deployment Strategy, Scale, and Record a Controlled Rollout",
  description:
    "Move a portal to rolling updates with no downtime, scale it up and record why.",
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
  tags: ["ckad", "kubernetes", "operations"],
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `set -e
export KUBECONFIG=/etc/rancher/k3s/k3s.yaml
kubectl rollout pause deployment/portal -n deploy-ops
kubectl patch deployment portal -n deploy-ops --type=strategic -p '{"spec":{"strategy":{"type":"RollingUpdate","rollingUpdate":{"maxSurge":1,"maxUnavailable":0}}}}'
kubectl set env deployment/portal -n deploy-ops RELEASE_CHANNEL=stable
kubectl annotate deployment/portal -n deploy-ops kubernetes.io/change-cause="enable-rolling-stable" --overwrite
kubectl scale deployment/portal -n deploy-ops --replicas=4
kubectl rollout resume deployment/portal -n deploy-ops
kubectl rollout status deployment/portal -n deploy-ops --timeout=60s`,
    },
    {
      // Trap: applies edits while paused and forgets to resume the Deployment
      testcase: "all",
      pass: false,
      input: `set -e
export KUBECONFIG=/etc/rancher/k3s/k3s.yaml
kubectl rollout pause deployment/portal -n deploy-ops
kubectl patch deployment portal -n deploy-ops --type=strategic -p '{"spec":{"strategy":{"type":"RollingUpdate","rollingUpdate":{"maxSurge":1,"maxUnavailable":0}}}}'
kubectl set env deployment/portal -n deploy-ops RELEASE_CHANNEL=stable
kubectl annotate deployment/portal -n deploy-ops kubernetes.io/change-cause="enable-rolling-stable" --overwrite
kubectl scale deployment/portal -n deploy-ops --replicas=4`,
    },
  ],
}

export default config
