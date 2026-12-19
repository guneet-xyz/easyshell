# Problem Statement

Install or upgrade the local offline Helm chart at **`/opt/charts/web-app`** as release **`checkout`** in namespace **`shop`** with overridden replica count and banner text.

# Requirements

- Create namespace **`shop`** and deploy Helm release **`checkout`** from **`/opt/charts/web-app`** with status **`deployed`**.
- Override chart values to:
  - **`replicaCount=2`**
  - **`bannerText="v2-live"`**
- Confirm Deployment **`checkout-web-app`** in **`shop`** reaches **`2/2`** ready and updated replicas (`nginx:1.27-alpine`, `imagePullPolicy: Never`).
- Confirm ClusterIP Service **`checkout-web-app`** in **`shop`** returns HTTP **`200`** containing **`v2-live`**.

# Environment

- Cluster is 100% airgapped; the chart at `/opt/charts/web-app` already uses local `nginx:1.27-alpine` with `pullPolicy: Never`.
