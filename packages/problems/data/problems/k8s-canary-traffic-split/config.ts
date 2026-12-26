import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "k8s-canary-traffic-split"

const config: ProblemConfig = {
  id: 183,
  slug: SLUG,
  title: "Canary Traffic Split Across Shared Kubernetes Service Selectors",
  description:
    "Send about a fifth of live traffic to a new version running beside the stable one.",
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
  tags: ["ckad", "kubernetes", "networking", "operations"],
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `set -e
export KUBECONFIG=/etc/rancher/k3s/k3s.yaml
cat <<'EOF' | kubectl apply -f -
apiVersion: v1
kind: ConfigMap
metadata:
  name: checkout-canary-html
  namespace: release-canary
data:
  index.html: |
    v2-canary
---
apiVersion: apps/v1
kind: Deployment
metadata:
  name: checkout-canary
  namespace: release-canary
spec:
  replicas: 1
  selector:
    matchLabels:
      app: checkout
      track: canary
  template:
    metadata:
      labels:
        app: checkout
        track: canary
    spec:
      volumes:
        - name: html
          configMap:
            name: checkout-canary-html
      containers:
        - name: web
          image: nginx:1.27-alpine
          imagePullPolicy: Never
          ports:
            - containerPort: 80
          readinessProbe:
            httpGet:
              path: /
              port: 80
            initialDelaySeconds: 1
            periodSeconds: 2
          volumeMounts:
            - name: html
              mountPath: /usr/share/nginx/html
              readOnly: true
EOF
kubectl rollout status deployment/checkout-canary -n release-canary --timeout=60s`,
    },
    {
      // Trap: wrong app label (app=checkout-canary instead of app=checkout), so checkout-svc never routes to canary
      testcase: "all",
      pass: false,
      input: `set -e
export KUBECONFIG=/etc/rancher/k3s/k3s.yaml
cat <<'EOF' | kubectl apply -f -
apiVersion: v1
kind: ConfigMap
metadata:
  name: checkout-canary-html
  namespace: release-canary
data:
  index.html: |
    v2-canary
---
apiVersion: apps/v1
kind: Deployment
metadata:
  name: checkout-canary
  namespace: release-canary
spec:
  replicas: 1
  selector:
    matchLabels:
      app: checkout-canary
      track: canary
  template:
    metadata:
      labels:
        app: checkout-canary
        track: canary
    spec:
      volumes:
        - name: html
          configMap:
            name: checkout-canary-html
      containers:
        - name: web
          image: nginx:1.27-alpine
          imagePullPolicy: Never
          ports:
            - containerPort: 80
          volumeMounts:
            - name: html
              mountPath: /usr/share/nginx/html
              readOnly: true
EOF
kubectl rollout status deployment/checkout-canary -n release-canary --timeout=60s`,
    },
  ],
}

export default config
