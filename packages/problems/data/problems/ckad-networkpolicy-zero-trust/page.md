# Problem Statement

By default, Kubernetes pods accept network traffic from any pod in the cluster. Zero-trust microservice isolation requires pairing a **namespace-wide default-deny ingress `NetworkPolicy`** with **explicit least-privilege allow policies**.

Namespace **`payments`** already runs three live pods and a Service enforced by `k3s`'s built-in **`kube-router`** NetworkPolicy controller:

- **`db`** (`nginx:1.27-alpine`, label `app=db`), exposed via ClusterIP Service **`db-svc:80`**
- **`api`** (`busybox:1.36`, label `app=api`) — trusted caller
- **`rogue`** (`busybox:1.36`, label `app=rogue`) — untrusted pod that currently has unrestricted access to `db-svc`

Lock down namespace **`payments`** with a default-deny ingress policy and an explicit allow policy so **only** pods labeled `app=api` can reach `app=db` on TCP port `80`. Make all changes in the live cluster, then click **Evaluate Environment**.

# Requirements

1. **Create `NetworkPolicy` `default-deny-ingress` in namespace `payments`**:
   - `spec.podSelector: {}` (selects all pods in namespace `payments`)
   - `spec.policyTypes: ["Ingress"]`
   - No `ingress` rules (denies all ingress by default).
2. **Create `NetworkPolicy` `allow-api-to-db` in namespace `payments`**:
   - `spec.podSelector.matchLabels`: `app: db`
   - `spec.policyTypes: ["Ingress"]`
   - `spec.ingress`: allows **only** pods matching `podSelector.matchLabels: { app: api }` on **`protocol: TCP`, `port: 80`**.
3. **Verify live data-plane enforcement**:
   - From pod **`api`**, `http://db-svc/` succeeds and returns `PAYMENTS_DB_OK`.
   - From pod **`rogue`**, `http://db-svc/` (and direct `db` Pod IP `:80`) is **actively blocked** by `kube-router`.

# Verification Checklist

Before evaluating, test both allowed and blocked traffic paths live:

- `kubectl get networkpolicy -n payments`
- `kubectl exec -n payments api -- wget -T 3 -qO- http://db-svc/` (must succeed with `PAYMENTS_DB_OK`)
- `kubectl exec -n payments rogue -- wget -T 3 -qO- http://db-svc/` (must time out / fail!)
