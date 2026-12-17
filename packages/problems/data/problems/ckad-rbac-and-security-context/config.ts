import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "ckad-rbac-and-security-context"

const config: ProblemConfig = {
  id: 177,
  slug: SLUG,
  title: "Configure Least-Privilege RBAC and a Hardened Pod SecurityContext",
  description:
    "In namespace audit, create ServiceAccount auditor-sa, least-privilege Role pod-reader (get/list/watch on pods and configmaps ONLY — never secrets or delete), RoleBinding auditor-binding, and hardened Pod auditor-pod (busybox:1.36, runAsNonRoot, UID 1000, readOnlyRootFilesystem, allowPrivilegeEscalation: false, drop ALL capabilities).",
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
kubectl create namespace audit --dry-run=client -o yaml | kubectl apply -f -
cat <<'EOF' | kubectl apply -f -
apiVersion: v1
kind: ServiceAccount
metadata:
  name: auditor-sa
  namespace: audit
---
apiVersion: rbac.authorization.k8s.io/v1
kind: Role
metadata:
  name: pod-reader
  namespace: audit
rules:
  - apiGroups: [""]
    resources: ["pods", "configmaps"]
    verbs: ["get", "list", "watch"]
---
apiVersion: rbac.authorization.k8s.io/v1
kind: RoleBinding
metadata:
  name: auditor-binding
  namespace: audit
subjects:
  - kind: ServiceAccount
    name: auditor-sa
    namespace: audit
roleRef:
  apiGroup: rbac.authorization.k8s.io
  kind: Role
  name: pod-reader
---
apiVersion: v1
kind: Pod
metadata:
  name: auditor-pod
  namespace: audit
spec:
  serviceAccountName: auditor-sa
  securityContext:
    runAsNonRoot: true
    runAsUser: 1000
  containers:
    - name: auditor
      image: busybox:1.36
      imagePullPolicy: Never
      command: ["sh", "-c", "sleep 3600"]
      securityContext:
        runAsNonRoot: true
        runAsUser: 1000
        readOnlyRootFilesystem: true
        allowPrivilegeEscalation: false
        capabilities:
          drop:
            - ALL
EOF
kubectl wait --for=condition=Ready pod/auditor-pod -n audit --timeout=60s`,
    },
    {
      // Trap: wildcard overly-permissive Role granting secrets/delete AND Pod missing hardened securityContext
      testcase: "all",
      pass: false,
      input: `set -e
export KUBECONFIG=/etc/rancher/k3s/k3s.yaml
kubectl create namespace audit --dry-run=client -o yaml | kubectl apply -f -
cat <<'EOF' | kubectl apply -f -
apiVersion: v1
kind: ServiceAccount
metadata:
  name: auditor-sa
  namespace: audit
---
apiVersion: rbac.authorization.k8s.io/v1
kind: Role
metadata:
  name: pod-reader
  namespace: audit
rules:
  - apiGroups: [""]
    resources: ["*"]
    verbs: ["*"]
---
apiVersion: rbac.authorization.k8s.io/v1
kind: RoleBinding
metadata:
  name: auditor-binding
  namespace: audit
subjects:
  - kind: ServiceAccount
    name: auditor-sa
    namespace: audit
roleRef:
  apiGroup: rbac.authorization.k8s.io
  kind: Role
  name: pod-reader
---
apiVersion: v1
kind: Pod
metadata:
  name: auditor-pod
  namespace: audit
spec:
  serviceAccountName: auditor-sa
  containers:
    - name: auditor
      image: busybox:1.36
      imagePullPolicy: Never
      command: ["sh", "-c", "sleep 3600"]
EOF
kubectl wait --for=condition=Ready pod/auditor-pod -n audit --timeout=60s`,
    },
  ],
}

export default config
