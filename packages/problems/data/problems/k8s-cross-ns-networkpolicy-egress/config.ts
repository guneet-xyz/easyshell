import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "k8s-cross-ns-networkpolicy-egress"

const config: ProblemConfig = {
  id: 193,
  slug: SLUG,
  title: "Enforce Cross-Namespace Ingress & Egress NetworkPolicies",
  description:
    "Pre-staged namespaces frontend (ui), app-tier (api + api-svc), data-tier (db + db-svc), and untrusted (intruder) are running. Apply NetworkPolicy api-netpol in app-tier so api accepts TCP 80 ingress ONLY from frontend role=ui pods and sends egress ONLY to CoreDNS (53/UDP+TCP in kube-system) and data-tier app=db on TCP 80.",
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
  name: api-netpol
  namespace: app-tier
spec:
  podSelector:
    matchLabels:
      app: api
  policyTypes:
    - Ingress
    - Egress
  ingress:
    - from:
        - namespaceSelector:
            matchLabels:
              tier: frontend
          podSelector:
            matchLabels:
              role: ui
      ports:
        - protocol: TCP
          port: 80
  egress:
    - to:
        - namespaceSelector:
            matchLabels:
              kubernetes.io/metadata.name: kube-system
      ports:
        - protocol: UDP
          port: 53
        - protocol: TCP
          port: 53
    - to:
        - namespaceSelector:
            matchLabels:
              tier: data
          podSelector:
            matchLabels:
              app: db
      ports:
        - protocol: TCP
          port: 80
EOF
sleep 2`,
    },
    {
      // Trap: enforces Ingress only (omits Egress policyType and egress allowlist, so api -> intruder remains allowed)
      testcase: "all",
      pass: false,
      input: `set -e
export KUBECONFIG=/etc/rancher/k3s/k3s.yaml
cat <<'EOF' | kubectl apply -f -
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: api-netpol
  namespace: app-tier
spec:
  podSelector:
    matchLabels:
      app: api
  policyTypes:
    - Ingress
  ingress:
    - from:
        - namespaceSelector:
            matchLabels:
              tier: frontend
          podSelector:
            matchLabels:
              role: ui
      ports:
        - protocol: TCP
          port: 80
EOF
sleep 2`,
    },
  ],
}

export default config
