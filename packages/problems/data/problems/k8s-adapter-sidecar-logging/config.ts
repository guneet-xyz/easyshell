import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "k8s-adapter-sidecar-logging"

const config: ProblemConfig = {
  id: 181,
  slug: SLUG,
  title: "Multi-Container Adapter Sidecar for Structured Access Logging",
  description:
    "Run a helper container that relabels a web server's logs and prints them as they arrive.",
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
  tags: ["ckad", "kubernetes", "logs", "operations"],
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `set -e
export KUBECONFIG=/etc/rancher/k3s/k3s.yaml
kubectl create namespace logging --dry-run=client -o yaml | kubectl apply -f -
cat <<'EOF' | kubectl apply -f -
apiVersion: v1
kind: Pod
metadata:
  name: web-adapter
  namespace: logging
  labels:
    app: web-adapter
spec:
  volumes:
    - name: nginx-logs
      emptyDir: {}
  containers:
    - name: web
      image: nginx:1.27-alpine
      imagePullPolicy: Never
      ports:
        - containerPort: 80
      volumeMounts:
        - name: nginx-logs
          mountPath: /var/log/nginx
    - name: adapter
      image: alpine:3.21
      imagePullPolicy: Never
      command:
        - sh
        - -c
        - 'until [ -f /var/log/nginx/access.log ]; do sleep 1; done; tail -n +1 -f /var/log/nginx/access.log | while IFS= read -r line; do echo "ADAPTER: $line"; done'
      volumeMounts:
        - name: nginx-logs
          mountPath: /var/log/nginx
          readOnly: true
EOF
kubectl wait --for=condition=Ready pod/web-adapter -n logging --timeout=60s`,
    },
    {
      // Trap: adapter prints a fake static ADAPTER: line instead of live-tailing /var/log/nginx/access.log
      testcase: "all",
      pass: false,
      input: `set -e
export KUBECONFIG=/etc/rancher/k3s/k3s.yaml
kubectl create namespace logging --dry-run=client -o yaml | kubectl apply -f -
cat <<'EOF' | kubectl apply -f -
apiVersion: v1
kind: Pod
metadata:
  name: web-adapter
  namespace: logging
spec:
  volumes:
    - name: nginx-logs
      emptyDir: {}
  containers:
    - name: web
      image: nginx:1.27-alpine
      imagePullPolicy: Never
      ports:
        - containerPort: 80
      volumeMounts:
        - name: nginx-logs
          mountPath: /var/log/nginx
    - name: adapter
      image: alpine:3.21
      imagePullPolicy: Never
      command:
        - sh
        - -c
        - 'echo "ADAPTER: static-placeholder"; sleep 3600'
      volumeMounts:
        - name: nginx-logs
          mountPath: /var/log/nginx
          readOnly: true
EOF
kubectl wait --for=condition=Ready pod/web-adapter -n logging --timeout=60s`,
    },
  ],
}

export default config
