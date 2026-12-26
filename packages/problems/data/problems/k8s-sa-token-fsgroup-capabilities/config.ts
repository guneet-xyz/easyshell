import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "k8s-sa-token-fsgroup-capabilities"

const config: ProblemConfig = {
  id: 191,
  slug: SLUG,
  title:
    "Disable ServiceAccount Token Automount and Configure fsGroup & Linux Capabilities",
  description:
    "Run a Pod with no API token, no root user and only one special privilege.",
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
  tags: ["ckad", "kubernetes", "security", "permissions"],
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `set -e
export KUBECONFIG=/etc/rancher/k3s/k3s.yaml
kubectl create namespace hardened --dry-run=client -o yaml | kubectl apply -f -
cat <<'EOF' | kubectl apply -f -
apiVersion: v1
kind: ServiceAccount
metadata:
  name: edge-sa
  namespace: hardened
automountServiceAccountToken: false
---
apiVersion: v1
kind: Pod
metadata:
  name: edge-pod
  namespace: hardened
spec:
  serviceAccountName: edge-sa
  securityContext:
    runAsUser: 1000
    fsGroup: 2000
  volumes:
    - name: data
      emptyDir: {}
  containers:
    - name: edge
      image: busybox:1.36
      imagePullPolicy: Never
      command: ["sleep", "3600"]
      volumeMounts:
        - name: data
          mountPath: /data
      securityContext:
        runAsUser: 1000
        capabilities:
          drop:
            - ALL
          add:
            - NET_BIND_SERVICE
EOF
kubectl wait --for=condition=Ready pod/edge-pod -n hardened --timeout=60s`,
    },
    {
      // Trap: leaves ServiceAccount token automount enabled and omits fsGroup 2000 and capabilities drop/add
      testcase: "all",
      pass: false,
      input: `set -e
export KUBECONFIG=/etc/rancher/k3s/k3s.yaml
kubectl create namespace hardened --dry-run=client -o yaml | kubectl apply -f -
cat <<'EOF' | kubectl apply -f -
apiVersion: v1
kind: ServiceAccount
metadata:
  name: edge-sa
  namespace: hardened
---
apiVersion: v1
kind: Pod
metadata:
  name: edge-pod
  namespace: hardened
spec:
  serviceAccountName: edge-sa
  volumes:
    - name: data
      emptyDir: {}
  containers:
    - name: edge
      image: busybox:1.36
      imagePullPolicy: Never
      command: ["sleep", "3600"]
      volumeMounts:
        - name: data
          mountPath: /data
      securityContext:
        runAsUser: 1000
EOF
kubectl wait --for=condition=Ready pod/edge-pod -n hardened --timeout=60s`,
    },
  ],
}

export default config
