# Problem Statement

Namespace **`net-lab`** runs a healthy 2-replica Deployment **`catalog`** (Pod labels `app=catalog, tier=backend`, port `80`) behind two broken Services: ClusterIP **`catalog-svc`** and NodePort **`catalog-np`**. Repair both Services without modifying Deployment **`catalog`**.

# Requirements

- Keep Deployment **`catalog`** in **`net-lab`** untouched (`2/2` Ready, labels `app=catalog, tier=backend`).
- Repair ClusterIP Service **`catalog-svc`**:
  - Match the `catalog` Pod labels (`app=catalog`, `tier=backend`) and change `targetPort` from `8080` to **`80`**.
  - Must expose **2** ready Endpoints on port `80`.
- Repair NodePort Service **`catalog-np`**:
  - Match the `catalog` Pod labels (`app=catalog`, `tier=backend`).
  - Must expose **2** ready Endpoints on port `80`.
- Confirm both `catalog-svc` (`ClusterIP:80`) and `catalog-np` (`10.250.0.1:<nodePort>`) return HTTP **`200`** containing **`Catalog Backend OK`**.
