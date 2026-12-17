# Problem Statement

**Helm** packages Kubernetes manifests into versioned, parameterized charts so application teams can install, upgrade, and roll back releases consistently across environments.

A local offline Helm chart is pre-staged on this node at **`/opt/charts/web-app`**. It templates a `ConfigMap`, a `Deployment` (`nginx:1.27-alpine`, `imagePullPolicy: Never`), and a `ClusterIP` `Service` with configurable `replicaCount` and `bannerText` values.

Deploy (or upgrade) the chart as Helm release **`checkout`** in namespace **`shop`** with **`replicaCount=2`** and **`bannerText="v2-live"`** — completely offline with zero external chart repos or image pulls. Make all changes in the live cluster, then click **Evaluate Environment**.

# Requirements

1. **Inspect the local chart**:
   - Review `/opt/charts/web-app/Chart.yaml`, `/opt/charts/web-app/values.yaml`, and `/opt/charts/web-app/templates/`.
2. **Deploy Helm release `checkout` in namespace `shop`**:
   - Create namespace **`shop`** (e.g. via `--create-namespace`).
   - Install or upgrade release **`checkout`** from **`/opt/charts/web-app`** with:
     - **`replicaCount=2`**
     - **`bannerText="v2-live"`**
   - Release status must be **`deployed`**.
3. **Verify healthy rollout and live Service response**:
   - Deployment **`checkout-web-app`** in namespace **`shop`** has **`2/2`** ready replicas.
   - `ClusterIP` Service **`checkout-web-app`** in namespace **`shop`** serves HTTP `200` containing **`v2-live`**.

# Verification Checklist

Before evaluating, confirm Helm release state, values, pods, and HTTP delivery:

- `helm status checkout -n shop`
- `helm get values checkout -n shop --all`
- `kubectl get deploy,pods,svc -n shop`
- `SVC_IP=$(kubectl get svc checkout-web-app -n shop -o jsonpath='{.spec.clusterIP}')`
- `curl -fsS "http://${SVC_IP}/"`
