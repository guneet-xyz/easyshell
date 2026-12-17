import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "ckad-networkpolicy-zero-trust"

const config: ProblemConfig = {
  id: 179,
  slug: SLUG,
  title: "Enforce Zero-Trust Pod Ingress with Kubernetes NetworkPolicies",
  description:
    "Namespace payments runs db (nginx:1.27-alpine, app=db, Service db-svc:80), api (busybox:1.36, app=api), and rogue (busybox:1.36, app=rogue). Apply a default-deny-ingress NetworkPolicy and an allow-api-to-db NetworkPolicy permitting ONLY app=api to reach app=db on TCP port 80, verified live inside the kube-router cluster.",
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
  tags: ["ckad", "kubernetes", "networking", "security"],
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `set -e
export KUBECONFIG=/etc/rancher/k3s/k3s.yaml
cat <<'EOF' | kubectl apply -f -
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: default-deny-ingress
  namespace: payments
spec:
  podSelector: {}
  policyTypes:
    - Ingress
---
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: allow-api-to-db
  namespace: payments
spec:
  podSelector:
    matchLabels:
      app: db
  policyTypes:
    - Ingress
  ingress:
    - from:
        - podSelector:
            matchLabels:
              app: api
      ports:
        - protocol: TCP
          port: 80
EOF
sleep 2`,
    },
    {
      // Trap: overly permissive allow-api-to-db selecting all pods (podSelector: {}) and missing default-deny-ingress
      testcase: "all",
      pass: false,
      input: `set -e
export KUBECONFIG=/etc/rancher/k3s/k3s.yaml
cat <<'EOF' | kubectl apply -f -
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: allow-api-to-db
  namespace: payments
spec:
  podSelector:
    matchLabels:
      app: db
  policyTypes:
    - Ingress
  ingress:
    - from:
        - podSelector: {}
      ports:
        - protocol: TCP
          port: 80
EOF
sleep 2`,
    },
  ],
}

export default config
