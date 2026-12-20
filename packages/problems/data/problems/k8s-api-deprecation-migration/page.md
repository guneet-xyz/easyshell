# Problem Statement

Three legacy YAML manifests under **`/opt/manifests/legacy/`** (`deployment.yaml`, `cronjob.yaml`, and `pdb.yaml`) target namespace **`api-migrate`** using removed beta API versions. Migrate all three manifests to their stable Kubernetes APIs and deploy them to the cluster.

# Requirements

- Save clean migrated manifests in **`/opt/manifests/migrated/`** with the same filenames, upgrading:
  - **`deployment.yaml`**: `extensions/v1beta1` to **`apps/v1`** (Deployment **`legacy-web`**, `2` replicas).
  - **`cronjob.yaml`**: `batch/v1beta1` to **`batch/v1`** (CronJob **`legacy-report`**).
  - **`pdb.yaml`**: `policy/v1beta1` to **`policy/v1`** (PodDisruptionBudget **`legacy-web-pdb`**).
- Remove all deprecated `v1beta1` API references from **`/opt/manifests/migrated/`** so each file passes server-side validation.
- Apply all three manifests to namespace **`api-migrate`** so **`legacy-web`** reaches **`2/2`** Ready, **`legacy-report`** exists, and **`legacy-web-pdb`** is active.

# Environment

- Airgapped cluster with pre-loaded images (`busybox:1.36`, `nginx:1.27-alpine`, `alpine:3.21`): set **`imagePullPolicy: Never`** on every container.
