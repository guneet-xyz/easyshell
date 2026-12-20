import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "k8s-static-pv-pvc-reclaim"

const config: ProblemConfig = {
  id: 182,
  slug: SLUG,
  title: "Static PersistentVolume with Retain Reclaim Policy and PVC Mount",
  description:
    "Bind pre-staged node data at /srv/k8s-pv/ledger/index.html using a static 200Mi ReadWriteOnce PersistentVolume named ledger-pv (storageClassName: manual, persistentVolumeReclaimPolicy: Retain), a PersistentVolumeClaim named ledger-pvc in namespace finance, and an nginx:1.27-alpine Deployment named ledger-web serving it at /usr/share/nginx/html.",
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
  tags: ["ckad", "kubernetes", "storage", "operations"],
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `set -e
export KUBECONFIG=/etc/rancher/k3s/k3s.yaml
kubectl create namespace finance --dry-run=client -o yaml | kubectl apply -f -
cat <<'EOF' | kubectl apply -f -
apiVersion: v1
kind: PersistentVolume
metadata:
  name: ledger-pv
spec:
  capacity:
    storage: 200Mi
  accessModes:
    - ReadWriteOnce
  storageClassName: manual
  persistentVolumeReclaimPolicy: Retain
  hostPath:
    path: /srv/k8s-pv/ledger
---
apiVersion: v1
kind: PersistentVolumeClaim
metadata:
  name: ledger-pvc
  namespace: finance
spec:
  accessModes:
    - ReadWriteOnce
  storageClassName: manual
  resources:
    requests:
      storage: 200Mi
---
apiVersion: apps/v1
kind: Deployment
metadata:
  name: ledger-web
  namespace: finance
spec:
  replicas: 1
  selector:
    matchLabels:
      app: ledger-web
  template:
    metadata:
      labels:
        app: ledger-web
    spec:
      volumes:
        - name: ledger-html
          persistentVolumeClaim:
            claimName: ledger-pvc
      containers:
        - name: web
          image: nginx:1.27-alpine
          imagePullPolicy: Never
          ports:
            - containerPort: 80
          volumeMounts:
            - name: ledger-html
              mountPath: /usr/share/nginx/html
              readOnly: true
EOF
kubectl rollout status deployment/ledger-web -n finance --timeout=60s`,
    },
    {
      // Trap: wrong reclaim policy (Delete) and Deployment bypasses PVC by mounting hostPath directly
      testcase: "all",
      pass: false,
      input: `set -e
export KUBECONFIG=/etc/rancher/k3s/k3s.yaml
kubectl create namespace finance --dry-run=client -o yaml | kubectl apply -f -
cat <<'EOF' | kubectl apply -f -
apiVersion: v1
kind: PersistentVolume
metadata:
  name: ledger-pv
spec:
  capacity:
    storage: 200Mi
  accessModes:
    - ReadWriteOnce
  storageClassName: manual
  persistentVolumeReclaimPolicy: Delete
  hostPath:
    path: /srv/k8s-pv/ledger
---
apiVersion: apps/v1
kind: Deployment
metadata:
  name: ledger-web
  namespace: finance
spec:
  replicas: 1
  selector:
    matchLabels:
      app: ledger-web
  template:
    metadata:
      labels:
        app: ledger-web
    spec:
      volumes:
        - name: ledger-html
          hostPath:
            path: /srv/k8s-pv/ledger
      containers:
        - name: web
          image: nginx:1.27-alpine
          imagePullPolicy: Never
          ports:
            - containerPort: 80
          volumeMounts:
            - name: ledger-html
              mountPath: /usr/share/nginx/html
EOF
kubectl rollout status deployment/ledger-web -n finance --timeout=60s`,
    },
  ],
}

export default config
