import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "ckad-configmap-secret-projected-vol"

const config: ProblemConfig = {
  id: 176,
  slug: SLUG,
  title: "Inject ConfigMap via envFrom and Mount Read-Only 0400 Secret Volume",
  description:
    "In namespace config-lab, create ConfigMap app-config (APP_ENV=production, LOG_LEVEL=info), Secret db-creds (DB_USER=appuser, DB_PASS=s3cr3t-k8s), and deploy Pod/Deployment config-demo (busybox:1.36, imagePullPolicy: Never) injecting app-config via envFrom and mounting db-creds read-only at /etc/db-creds with mode 0400.",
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
  tags: ["ckad", "kubernetes", "security", "operations"],
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `set -e
export KUBECONFIG=/etc/rancher/k3s/k3s.yaml
kubectl create namespace config-lab --dry-run=client -o yaml | kubectl apply -f -
kubectl create configmap app-config -n config-lab \
  --from-literal=APP_ENV=production \
  --from-literal=LOG_LEVEL=info \
  --dry-run=client -o yaml | kubectl apply -f -
kubectl create secret generic db-creds -n config-lab \
  --from-literal=DB_USER=appuser \
  --from-literal=DB_PASS=s3cr3t-k8s \
  --dry-run=client -o yaml | kubectl apply -f -
cat <<'EOF' | kubectl apply -f -
apiVersion: v1
kind: Pod
metadata:
  name: config-demo
  namespace: config-lab
  labels:
    app: config-demo
spec:
  volumes:
    - name: creds-vol
      secret:
        secretName: db-creds
        defaultMode: 0400
  containers:
    - name: app
      image: busybox:1.36
      imagePullPolicy: Never
      command: ["sleep", "3600"]
      envFrom:
        - configMapRef:
            name: app-config
      volumeMounts:
        - name: creds-vol
          mountPath: /etc/db-creds
          readOnly: true
EOF
kubectl wait --for=condition=Ready pod/config-demo -n config-lab --timeout=60s`,
    },
    {
      // Trap: mounts Secret db-creds without defaultMode 0400 (leaves 0644) and without readOnly: true
      testcase: "all",
      pass: false,
      input: `set -e
export KUBECONFIG=/etc/rancher/k3s/k3s.yaml
kubectl create namespace config-lab --dry-run=client -o yaml | kubectl apply -f -
kubectl create configmap app-config -n config-lab \
  --from-literal=APP_ENV=production \
  --from-literal=LOG_LEVEL=info \
  --dry-run=client -o yaml | kubectl apply -f -
kubectl create secret generic db-creds -n config-lab \
  --from-literal=DB_USER=appuser \
  --from-literal=DB_PASS=s3cr3t-k8s \
  --dry-run=client -o yaml | kubectl apply -f -
cat <<'EOF' | kubectl apply -f -
apiVersion: v1
kind: Pod
metadata:
  name: config-demo
  namespace: config-lab
spec:
  volumes:
    - name: creds-vol
      secret:
        secretName: db-creds
  containers:
    - name: app
      image: busybox:1.36
      imagePullPolicy: Never
      command: ["sleep", "3600"]
      envFrom:
        - configMapRef:
            name: app-config
      volumeMounts:
        - name: creds-vol
          mountPath: /etc/db-creds
EOF
kubectl wait --for=condition=Ready pod/config-demo -n config-lab --timeout=60s`,
    },
  ],
}

export default config
