# Problem Statement

Kubernetes relies on three container probes to keep applications healthy without premature restarts:

- **`startupProbe`** protects slow-starting applications until initial boot succeeds.
- **`readinessProbe`** controls whether a Pod's IP receives Service traffic.
- **`livenessProbe`** restarts a container when it becomes deadlocked or unresponsive.

Namespace **`observability`** already runs Deployment **`health-api`** (`nginx:1.27-alpine`, serving on port `80`), but its probes are misconfigured — causing repeated readiness failures and liveness restarts. Diagnose the failing probes, repair `readinessProbe` and `livenessProbe`, and add a `startupProbe`. Make all changes in the live cluster, then click **Evaluate Environment**.

# Requirements

1. **Diagnose `health-api` in namespace `observability`**:
   - Inspect `kubectl describe pod -n observability -l app=health-api` and `kubectl logs -n observability -l app=health-api` to identify why `livenessProbe` and `readinessProbe` fail.
2. **Fix `readinessProbe`**:
   - Configure `httpGet` with **`path: /`** and **`port: 80`**.
3. **Fix `livenessProbe`**:
   - Configure `httpGet` with **`path: /`** and **`port: 80`**.
4. **Add `startupProbe`**:
   - Add a `startupProbe` with **`httpGet`** (`path: /`, `port: 80`, e.g., `periodSeconds: 2`, `failureThreshold: 10`).
5. **Confirm healthy rollout**:
   - Deployment **`health-api`** finishes rolling out (`1/1` Ready), the new Pod reports `Ready=True` with **`0` restarts**, and responds with HTTP `200` on port `80`.

# Verification Checklist

Before evaluating, confirm probe specs and zero restarts on the new Pod:

- `kubectl rollout status deployment/health-api -n observability`
- `kubectl get pods -n observability`
- `kubectl describe deploy health-api -n observability`
