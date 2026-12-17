# Problem Statement

Zero-downtime Kubernetes rollouts rely on **`RollingUpdate`** strategies (`maxSurge: 1`, `maxUnavailable: 0`) so a faulty release never takes healthy replicas offline. When a bad revision stalls a rollout, you must inspect the rollout status, history, and failing pod logs, then safely roll back (or patch forward) to restore a clean state.

Namespace **`release`** already contains Deployment **`storefront`** and Service **`storefront-svc`**. A faulty revision 2 rollout was triggered and is currently stuck. Diagnose the failure and restore **`storefront`** to a healthy `3/3` rollout serving HTTP `200`. Make all changes in the live cluster, then click **Evaluate Environment**.

# Requirements

1. **Diagnose the stalled rollout**:
   - Inspect `kubectl rollout status deployment/storefront -n release`, `kubectl rollout history deployment/storefront -n release`, and the failing Pod in namespace `release`.
2. **Restore healthy `nginx:1.27-alpine` replicas**:
   - Roll back (`kubectl rollout undo`) or repair Deployment **`storefront`** in namespace **`release`** so its container runs **`nginx:1.27-alpine`** (`imagePullPolicy: Never`) without the broken crash command.
   - Ensure **`replicas: 3`** with **`3/3` ready and updated replicas** and no crashing surge pods remaining.
3. **Preserve zero-downtime RollingUpdate strategy**:
   - Keep `strategy.type: RollingUpdate`, **`maxSurge: 1`**, and **`maxUnavailable: 0`**.
4. **Verify live HTTP delivery**:
   - Service **`storefront-svc`** in namespace **`release`** serves HTTP `200` containing **`Storefront v1 Live`**.

# Verification Checklist

Before evaluating, confirm rollout completion, strategy, and HTTP response:

- `kubectl rollout status deployment/storefront -n release`
- `kubectl get deploy,pods,svc -n release`
- `SVC_IP=$(kubectl get svc storefront-svc -n release -o jsonpath='{.spec.clusterIP}')`
- `curl -fsS "http://${SVC_IP}/"`
