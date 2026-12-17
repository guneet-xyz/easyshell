import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "ckad-init-sidecar-pod"

const config: ProblemConfig = {
  id: 170,
  slug: SLUG,
  title: "Multi-Container Pod with Init Container and Sidecar",
  description:
    "In namespace app-design, deploy a multi-container Pod named web-bundle sharing an emptyDir volume across an initContainer (busybox:1.36) that writes /work/index.html, a main nginx:1.27-alpine container serving it on port 80, and a busybox:1.36 sidecar reading the shared volume — all airgapped with imagePullPolicy: Never.",
  difficulty: "easy",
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
kubectl create namespace app-design --dry-run=client -o yaml | kubectl apply -f -
cat <<'EOF' | kubectl apply -f -
apiVersion: v1
kind: Pod
metadata:
  name: web-bundle
  namespace: app-design
  labels:
    app: web-bundle
spec:
  volumes:
    - name: shared-work
      emptyDir: {}
  initContainers:
    - name: html-init
      image: busybox:1.36
      imagePullPolicy: Never
      command:
        - sh
        - -c
        - echo '<h1>Init Ready CKAD</h1>' > /work/index.html
      volumeMounts:
        - name: shared-work
          mountPath: /work
  containers:
    - name: web
      image: nginx:1.27-alpine
      imagePullPolicy: Never
      ports:
        - containerPort: 80
      volumeMounts:
        - name: shared-work
          mountPath: /usr/share/nginx/html
          readOnly: true
    - name: sidecar
      image: busybox:1.36
      imagePullPolicy: Never
      command:
        - sh
        - -c
        - while true; do cat /work/index.html >/dev/null; date >> /work/heartbeat.log; sleep 10; done
      volumeMounts:
        - name: shared-work
          mountPath: /work
EOF
kubectl wait --for=condition=Ready pod/web-bundle -n app-design --timeout=60s`,
    },
    {
      // Trap: single-container nginx pod without initContainer or sidecar container
      testcase: "all",
      pass: false,
      input: `set -e
export KUBECONFIG=/etc/rancher/k3s/k3s.yaml
kubectl create namespace app-design --dry-run=client -o yaml | kubectl apply -f -
cat <<'EOF' | kubectl apply -f -
apiVersion: v1
kind: Pod
metadata:
  name: web-bundle
  namespace: app-design
spec:
  containers:
    - name: web
      image: nginx:1.27-alpine
      imagePullPolicy: Never
      ports:
        - containerPort: 80
EOF
kubectl wait --for=condition=Ready pod/web-bundle -n app-design --timeout=60s`,
    },
  ],
}

export default config
