# Problem Statement

Namespace **`payments`** runs pods **`db`** (`app=db`, exposed via ClusterIP Service **`db-svc:80`**), **`api`** (`app=api`), and **`rogue`** (`app=rogue`) under `kube-router` NetworkPolicy enforcement. Isolate the namespace with default-deny ingress and allow only **`api`** to reach **`db`** on TCP port `80`.

# Requirements

- Create NetworkPolicy **`default-deny-ingress`** in namespace **`payments`**:
  - `spec.podSelector: {}`
  - `spec.policyTypes: ["Ingress"]`
  - No `ingress` rules (blocks all ingress by default).
- Create NetworkPolicy **`allow-api-to-db`** in namespace **`payments`**:
  - `spec.podSelector`: `matchLabels: { app: db }`
  - `spec.policyTypes: ["Ingress"]`
  - Allow ingress **only** from pods matching `app: api` on **TCP port `80`** (no wildcard peers).
- Live enforcement: **`api`** → `http://db-svc/` returns **`PAYMENTS_DB_OK`**, while **`rogue`** is blocked from both `db-svc:80` and the `db` Pod IP `:80`.
