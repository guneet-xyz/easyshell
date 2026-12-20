import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "k8s-kustomize-overlays-deploy"

const config: ProblemConfig = {
  id: 184,
  slug: SLUG,
  title: "Repair and Deploy a Production Kustomize Overlay",
  description:
    "Repair the pre-staged broken Kustomize overlay under /opt/kustomize/{base,overlays/prod} targeting namespace kustomize-prod by fixing the imagePullPolicy to Never, adding namePrefix: prod-, patching replicas to 3, adding a configMapGenerator with APP_TIER=prod, and deploying via kustomize build / kubectl apply -k.",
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
  tags: ["ckad", "kubernetes", "operations"],
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `set -e
export KUBECONFIG=/etc/rancher/k3s/k3s.yaml
cat <<'EOF' > /opt/kustomize/overlays/prod/kustomization.yaml
apiVersion: kustomize.config.k8s.io/v1beta1
kind: Kustomization
namespace: kustomize-prod
namePrefix: prod-
resources:
  - ../../base
patches:
  - path: patch-deployment.yaml
configMapGenerator:
  - name: app-config
    literals:
      - APP_TIER=prod
EOF
cat <<'EOF' > /opt/kustomize/overlays/prod/patch-deployment.yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: web
spec:
  replicas: 3
  template:
    spec:
      containers:
        - name: web
          image: nginx:1.27-alpine
          imagePullPolicy: Never
EOF
kubectl create namespace kustomize-prod --dry-run=client -o yaml | kubectl apply -f -
kustomize build /opt/kustomize/overlays/prod | kubectl apply -f -
kubectl rollout status deployment/prod-web -n kustomize-prod --timeout=60s`,
    },
    {
      // Trap: fixes pull policy, namePrefix, and configMapGenerator, but leaves replicas at 1 instead of 3
      testcase: "all",
      pass: false,
      input: `set -e
export KUBECONFIG=/etc/rancher/k3s/k3s.yaml
cat <<'EOF' > /opt/kustomize/overlays/prod/kustomization.yaml
apiVersion: kustomize.config.k8s.io/v1beta1
kind: Kustomization
namespace: kustomize-prod
namePrefix: prod-
resources:
  - ../../base
patches:
  - path: patch-deployment.yaml
configMapGenerator:
  - name: app-config
    literals:
      - APP_TIER=prod
EOF
cat <<'EOF' > /opt/kustomize/overlays/prod/patch-deployment.yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: web
spec:
  replicas: 1
  template:
    spec:
      containers:
        - name: web
          image: nginx:1.27-alpine
          imagePullPolicy: Never
EOF
kubectl create namespace kustomize-prod --dry-run=client -o yaml | kubectl apply -f -
kubectl apply -k /opt/kustomize/overlays/prod
kubectl rollout status deployment/prod-web -n kustomize-prod --timeout=60s`,
    },
  ],
}

export default config
