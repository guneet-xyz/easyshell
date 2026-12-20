# Problem Statement

A broken Kustomize layout is pre-staged at **`/opt/kustomize/base`** and **`/opt/kustomize/overlays/prod`** for namespace **`kustomize-prod`**. Repair the production overlay and deploy it to the cluster.

# Requirements

- Fix **`/opt/kustomize/overlays/prod`** so `kustomize build /opt/kustomize/overlays/prod` succeeds and targets namespace **`kustomize-prod`**:
  - Add **`namePrefix: prod-`** so the Deployment renders as **`prod-web`** and the Service as **`prod-web-svc`**.
  - Update the Deployment patch so **`prod-web`** runs **`3`** replicas using **`nginx:1.27-alpine`** with **`imagePullPolicy: Never`**.
  - Add a **`configMapGenerator`** for **`app-config`** defining **`APP_TIER=prod`** so `prod-web` pods receive `APP_TIER=prod` in their environment.
- Deploy the repaired overlay to namespace **`kustomize-prod`** and verify **`prod-web`** reaches **`3/3`** Ready replicas and **`prod-web-svc`** responds with HTTP **`200`**.

# Environment

- Airgapped cluster with pre-loaded images (`busybox:1.36`, `nginx:1.27-alpine`, `alpine:3.21`): set **`imagePullPolicy: Never`** on every container.
