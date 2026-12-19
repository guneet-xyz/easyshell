# Problem Statement

In namespace **`config-lab`**, create a `ConfigMap` and an `Opaque` `Secret`, then deploy a Pod (or Deployment) named **`config-demo`** that injects configuration as environment variables and mounts credentials as read-only `0400` files.

# Requirements

- Create namespace **`config-lab`**.
- Create ConfigMap **`app-config`** in **`config-lab`** with:
  - `APP_ENV=production`
  - `LOG_LEVEL=info`
- Create `Opaque` Secret **`db-creds`** in **`config-lab`** with:
  - `DB_USER=appuser`
  - `DB_PASS=s3cr3t-k8s`
- Run Pod (or Deployment) **`config-demo`** in **`config-lab`** using **`busybox:1.36`** (kept running):
  - Inject all keys from **`app-config`** via **`envFrom`** (`configMapRef`).
  - Mount **`db-creds`** (via `secret` or `projected` volume) at **`/etc/db-creds`** with **`readOnly: true`** and **`defaultMode: 0400`** (`256`).

# Environment

- Airgapped cluster with pre-loaded `busybox:1.36`: set **`imagePullPolicy: Never`**.
