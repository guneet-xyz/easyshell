import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "k8s-resourcequota-and-limitrange"

const config: ProblemConfig = {
  id: 189,
  slug: SLUG,
  title: "Enforce Namespace LimitRange and ResourceQuota and Repair Workload",
  description:
    "Namespace team-alpha needs resource governance and a blocked Deployment fixed. Create LimitRange default-limits (default 200m/128Mi, defaultRequest 100m/64Mi) and ResourceQuota team-quota (pods 6, requests 1/512Mi, limits 2/1Gi), then repair pre-staged Deployment alpha-web (nginx:1.27-alpine, 2 replicas) so both Pods satisfy quota and reach 2/2 Ready.",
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
  tags: ["ckad", "kubernetes", "operations", "security"],
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `set -e
export KUBECONFIG=/etc/rancher/k3s/k3s.yaml
cat <<'EOF' | kubectl apply -f -
apiVersion: v1
kind: LimitRange
metadata:
  name: default-limits
  namespace: team-alpha
spec:
  limits:
    - type: Container
      default:
        cpu: 200m
        memory: 128Mi
      defaultRequest:
        cpu: 100m
        memory: 64Mi
---
apiVersion: v1
kind: ResourceQuota
metadata:
  name: team-quota
  namespace: team-alpha
spec:
  hard:
    pods: "6"
    requests.cpu: "1"
    requests.memory: "512Mi"
    limits.cpu: "2"
    limits.memory: "1Gi"
EOF
kubectl patch deployment alpha-web -n team-alpha --type='json' -p='[{"op":"remove","path":"/spec/template/spec/containers/0/resources"}]'
kubectl rollout status deployment/alpha-web -n team-alpha --timeout=60s`,
    },
    {
      // Trap: repairs alpha-web so it reaches 2/2 Ready without creating LimitRange default-limits or ResourceQuota team-quota
      testcase: "all",
      pass: false,
      input: `set -e
export KUBECONFIG=/etc/rancher/k3s/k3s.yaml
kubectl set resources deployment/alpha-web -n team-alpha --requests=cpu=100m,memory=64Mi --limits=cpu=200m,memory=128Mi
kubectl rollout status deployment/alpha-web -n team-alpha --timeout=60s`,
    },
  ],
}

export default config
