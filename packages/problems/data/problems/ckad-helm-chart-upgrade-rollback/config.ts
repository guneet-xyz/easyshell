import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "ckad-helm-chart-upgrade-rollback"

const config: ProblemConfig = {
  id: 173,
  slug: SLUG,
  title: "Install and Upgrade an Offline Helm Chart Release",
  description:
    "Install or upgrade the local offline Helm chart at /opt/charts/web-app as release checkout in namespace shop with replicaCount=2 and bannerText='v2-live' (100% airgapped using nginx:1.27-alpine and imagePullPolicy: Never), then verify Helm release status, computed values, 2/2 ready pods, and live Service HTTP response.",
  difficulty: "medium",
  runtime: "k8s-cluster",
  terminal_mode: "pty",
  grading_mode: "live_verify",
  resource_limits: {
    memory_mb: 1024,
    cpus: 2,
    network_mode: "none",
    timeout_ms: 90_000,
  },
  tags: ["ckad", "kubernetes", "helm", "operations"],
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `set -e
export KUBECONFIG=/etc/rancher/k3s/k3s.yaml
helm upgrade --install checkout /opt/charts/web-app \
  --namespace shop \
  --create-namespace \
  --set replicaCount=2 \
  --set bannerText=v2-live
kubectl rollout status deployment/checkout-web-app -n shop --timeout=60s`,
    },
    {
      // Trap: installs Helm release with default values (replicaCount=1, bannerText=v1-default) instead of overriding both values
      testcase: "all",
      pass: false,
      input: `set -e
export KUBECONFIG=/etc/rancher/k3s/k3s.yaml
helm install checkout /opt/charts/web-app --namespace shop --create-namespace
kubectl rollout status deployment/checkout-web-app -n shop --timeout=60s`,
    },
  ],
}

export default config
