# Problem Statement

When a multi-container Pod misbehaves, running `kubectl logs` without `-c <container>` fails or inspects the wrong container. Furthermore, environment variables injected from a `ConfigMap` via `envFrom` are **not** automatically reloaded in already-running Pods — you must roll the Deployment (`kubectl rollout restart`) after updating the `ConfigMap`.

Namespace **`triage`** already contains ConfigMap **`processor-cfg`** and multi-container Deployment **`order-processor`** (`proxy` + `worker`). The `worker` container is crashing on startup. Inspect its logs, repair the configuration, and restart the Deployment so both containers are healthy. Make all changes in the live cluster, then click **Evaluate Environment**.

# Requirements

1. **Inspect multi-container logs**:
   - Use `kubectl logs -n triage -l app=order-processor -c worker` (or `--previous`) to read the exact failure message from the `worker` container.
2. **Fix ConfigMap `processor-cfg`**:
   - Update ConfigMap **`processor-cfg`** in namespace **`triage`** so **`QUEUE_MODE`** is set to **`active`**.
3. **Restart Deployment `order-processor`**:
   - Roll Deployment **`order-processor`** in namespace **`triage`** (`kubectl rollout restart deployment/order-processor -n triage`) so a fresh Pod picks up the updated environment variable.
4. **Verify healthy containers and logs**:
   - Both `proxy` and `worker` containers report **`2/2` Running and Ready**.
   - `worker` logs contain **`WORKER_READY mode=active`**.

# Verification Checklist

Before evaluating, confirm ConfigMap data, Pod readiness, and worker logs:

- `kubectl get cm processor-cfg -n triage -o yaml`
- `kubectl get pods -n triage`
- `kubectl logs -n triage -l app=order-processor -c worker`
