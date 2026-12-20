import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "k8s-headless-service-and-coredns"

const config: ProblemConfig = {
  id: 192,
  slug: SLUG,
  title: "Expose a StatefulSet with a Headless Service and Per-Pod CoreDNS",
  description:
    "In namespace stateful-net, create Headless Service web-hs (clusterIP: None, port 80, selector app=web-sts) and a 2-replica StatefulSet web (serviceName: web-hs, nginx:1.27-alpine) so CoreDNS resolves web-0 and web-1 FQDNs to each Pod IP with live HTTP 200 responses.",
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
  tags: ["ckad", "kubernetes", "networking", "services"],
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `set -e
export KUBECONFIG=/etc/rancher/k3s/k3s.yaml
kubectl create namespace stateful-net --dry-run=client -o yaml | kubectl apply -f -
cat <<'EOF' | kubectl apply -f -
apiVersion: v1
kind: Service
metadata:
  name: web-hs
  namespace: stateful-net
spec:
  clusterIP: None
  selector:
    app: web-sts
  ports:
    - name: http
      port: 80
      targetPort: 80
---
apiVersion: apps/v1
kind: StatefulSet
metadata:
  name: web
  namespace: stateful-net
spec:
  serviceName: web-hs
  replicas: 2
  selector:
    matchLabels:
      app: web-sts
  template:
    metadata:
      labels:
        app: web-sts
    spec:
      containers:
        - name: nginx
          image: nginx:1.27-alpine
          imagePullPolicy: Never
          ports:
            - containerPort: 80
              name: http
EOF
kubectl rollout status statefulset/web -n stateful-net --timeout=60s`,
    },
    {
      // Trap: regular ClusterIP Service (omits clusterIP: None), so no per-pod CoreDNS A records exist
      testcase: "all",
      pass: false,
      input: `set -e
export KUBECONFIG=/etc/rancher/k3s/k3s.yaml
kubectl create namespace stateful-net --dry-run=client -o yaml | kubectl apply -f -
cat <<'EOF' | kubectl apply -f -
apiVersion: v1
kind: Service
metadata:
  name: web-hs
  namespace: stateful-net
spec:
  type: ClusterIP
  selector:
    app: web-sts
  ports:
    - name: http
      port: 80
      targetPort: 80
---
apiVersion: apps/v1
kind: StatefulSet
metadata:
  name: web
  namespace: stateful-net
spec:
  serviceName: web-hs
  replicas: 2
  selector:
    matchLabels:
      app: web-sts
  template:
    metadata:
      labels:
        app: web-sts
    spec:
      containers:
        - name: nginx
          image: nginx:1.27-alpine
          imagePullPolicy: Never
          ports:
            - containerPort: 80
              name: http
EOF
kubectl rollout status statefulset/web -n stateful-net --timeout=60s`,
    },
  ],
}

export default config
