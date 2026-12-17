import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "ckad-service-selector-endpoints-fix"

const config: ProblemConfig = {
  id: 178,
  slug: SLUG,
  title: "Repair Broken ClusterIP and NodePort Service Selectors & Endpoints",
  description:
    "Namespace net-lab runs a healthy 2-replica nginx Deployment (app=catalog, tier=backend, port 80) behind two broken Services: ClusterIP catalog-svc (wrong selector app=catalogue and targetPort 8080) and NodePort catalog-np (wrong selector tier=frontend). Fix both Services without deleting the Deployment and verify populated Endpoints plus live HTTP 200 on both ClusterIP and NodePort.",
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
  tags: ["ckad", "kubernetes", "networking", "troubleshooting"],
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `set -e
export KUBECONFIG=/etc/rancher/k3s/k3s.yaml
kubectl patch service catalog-svc -n net-lab --type='json' -p='[
  {"op":"replace","path":"/spec/selector","value":{"app":"catalog","tier":"backend"}},
  {"op":"replace","path":"/spec/ports/0/targetPort","value":80}
]'
kubectl patch service catalog-np -n net-lab --type='json' -p='[
  {"op":"replace","path":"/spec/selector","value":{"app":"catalog","tier":"backend"}}
]'
for _ in 1 2 3 4 5 6 7 8 9 10; do
  ep1=$(kubectl get endpoints catalog-svc -n net-lab -o json | jq '[.subsets[]?.addresses[]?] | length')
  ep2=$(kubectl get endpoints catalog-np -n net-lab -o json | jq '[.subsets[]?.addresses[]?] | length')
  if [ "$ep1" = "2" ] && [ "$ep2" = "2" ]; then
    break
  fi
  sleep 0.5
done`,
    },
    {
      // Trap: fixes catalog-svc selector to app=catalog but leaves wrong targetPort 8080 and leaves catalog-np broken
      testcase: "all",
      pass: false,
      input: `set -e
export KUBECONFIG=/etc/rancher/k3s/k3s.yaml
kubectl patch service catalog-svc -n net-lab --type='json' -p='[
  {"op":"replace","path":"/spec/selector","value":{"app":"catalog"}}
]'`,
    },
  ],
}

export default config
