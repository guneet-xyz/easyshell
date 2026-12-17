# Problem Statement

Production Kubernetes applications separate non-sensitive configuration (**`ConfigMap`**) from credentials (**`Secret`**). Non-sensitive key-value pairs are commonly injected as environment variables via **`envFrom`**, while sensitive credentials are mounted as **read-only files with restrictive permissions (`0400`)** so they never leak into `env` dumps or process listings.

Create namespace **`config-lab`**, create ConfigMap **`app-config`** and Secret **`db-creds`**, and run Pod (or Deployment) **`config-demo`** consuming both securely. Make all changes in the live cluster, then click **Evaluate Environment**.

# Requirements

1. **Namespace**:
   - Create namespace **`config-lab`**.
2. **ConfigMap `app-config`**:
   - Namespace: **`config-lab`**
   - Keys:
     - `APP_ENV=production`
     - `LOG_LEVEL=info`
3. **Secret `db-creds`**:
   - Namespace: **`config-lab`** (`Opaque`)
   - Keys:
     - `DB_USER=appuser`
     - `DB_PASS=s3cr3t-k8s`
4. **Pod (or Deployment) `config-demo`**:
   - Namespace: **`config-lab`**
   - Container image: **`busybox:1.36`** with **`imagePullPolicy: Never`** and command `["sleep", "3600"]`.
   - Injects all keys from **`app-config`** via **`envFrom`** (`configMapRef.name: app-config`).
   - Mounts Secret **`db-creds`** (either directly via `secret` volume or via a `projected` volume) at **`/etc/db-creds`** with **`readOnly: true`** and **`defaultMode: 0400`** (`256`).

# Verification Checklist

Before evaluating, inspect environment variables and mounted secret permissions inside the running container:

- `kubectl exec -n config-lab config-demo -- env | grep -E 'APP_ENV|LOG_LEVEL'`
- `kubectl exec -n config-lab config-demo -- ls -lL /etc/db-creds`
- `kubectl exec -n config-lab config-demo -- cat /etc/db-creds/DB_USER /etc/db-creds/DB_PASS`
