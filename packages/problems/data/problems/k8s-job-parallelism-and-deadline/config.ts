import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "k8s-job-parallelism-and-deadline"

const config: ProblemConfig = {
  id: 180,
  slug: SLUG,
  title: "Parallel Batch Job with Completions, Backoff, and Active Deadline",
  description:
    "In namespace batch-ops, run a batch/v1 Job named batch-worker using busybox:1.36 (imagePullPolicy: Never) with completions: 4, parallelism: 2, backoffLimit: 3, and activeDeadlineSeconds: 60 that prints work-done and completes all 4 Pods cleanly.",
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
  tags: ["ckad", "kubernetes", "scheduling", "operations"],
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `set -e
export KUBECONFIG=/etc/rancher/k3s/k3s.yaml
kubectl create namespace batch-ops --dry-run=client -o yaml | kubectl apply -f -
cat <<'EOF' | kubectl apply -f -
apiVersion: batch/v1
kind: Job
metadata:
  name: batch-worker
  namespace: batch-ops
spec:
  completions: 4
  parallelism: 2
  backoffLimit: 3
  activeDeadlineSeconds: 60
  template:
    spec:
      restartPolicy: Never
      containers:
        - name: worker
          image: busybox:1.36
          imagePullPolicy: Never
          command:
            - sh
            - -c
            - echo "work-done"
EOF
kubectl wait --for=condition=complete job/batch-worker -n batch-ops --timeout=60s`,
    },
    {
      // Trap: wrong completions/parallelism and missing activeDeadlineSeconds
      testcase: "all",
      pass: false,
      input: `set -e
export KUBECONFIG=/etc/rancher/k3s/k3s.yaml
kubectl create namespace batch-ops --dry-run=client -o yaml | kubectl apply -f -
cat <<'EOF' | kubectl apply -f -
apiVersion: batch/v1
kind: Job
metadata:
  name: batch-worker
  namespace: batch-ops
spec:
  completions: 2
  parallelism: 1
  backoffLimit: 3
  template:
    spec:
      restartPolicy: Never
      containers:
        - name: worker
          image: busybox:1.36
          imagePullPolicy: Never
          command:
            - sh
            - -c
            - echo "work-done"
EOF
kubectl wait --for=condition=complete job/batch-worker -n batch-ops --timeout=60s`,
    },
  ],
}

export default config
