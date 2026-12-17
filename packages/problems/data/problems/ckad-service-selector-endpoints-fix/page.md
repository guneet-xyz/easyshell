# Problem Statement

When a Kubernetes `Service` returns `Connection refused` or has `<none>` under `Endpoints`, the culprit is almost always a **label selector mismatch** or a **wrong `targetPort`**.

Namespace **`net-lab`** already contains a healthy 2-replica Nginx Deployment named **`catalog`** (Pod labels `app=catalog, tier=backend`, serving on container port `80`) along with two broken Services:

- **`catalog-svc`** (`ClusterIP`)
- **`catalog-np`** (`NodePort`)

Diagnose and repair **both** Services **without deleting or modifying Deployment `catalog`**, then confirm both Services have 2 populated `Endpoints` and serve HTTP `200` live. Make all changes in the live cluster, then click **Evaluate Environment**.

# Requirements

1. **Keep Deployment `catalog` intact**:
   - Do **not** delete or alter the labels/replicas of Deployment **`catalog`** (`2/2` Ready, labels `app=catalog, tier=backend`, port `80`).
2. **Fix `ClusterIP` Service `catalog-svc`**:
   - Repair its `spec.selector` so it selects the `catalog` Pods (`app=catalog`, `tier=backend`).
   - Repair its `targetPort` from `8080` to **`80`**.
   - Verify `kubectl get endpoints catalog-svc -n net-lab` shows **2 Pod IPs on port 80**.
3. **Fix `NodePort` Service `catalog-np`**:
   - Repair its `spec.selector` so it selects the `catalog` Pods (`app=catalog`, `tier=backend`).
   - Verify `kubectl get endpoints catalog-np -n net-lab` shows **2 Pod IPs on port 80**.
4. **Verify live HTTP `200` on both Services**:
   - Both `catalog-svc` (`ClusterIP:80`) and `catalog-np` (`10.250.0.1:<nodePort>`) return HTTP `200` containing **`Catalog Backend OK`**.

# Verification Checklist

Before evaluating, inspect Endpoints and curl both Services:

- `kubectl get pods -n net-lab --show-labels`
- `kubectl get svc,endpoints -n net-lab`
- `CIP=$(kubectl get svc catalog-svc -n net-lab -o jsonpath='{.spec.clusterIP}') && curl -fsS "http://${CIP}/"`
- `NP=$(kubectl get svc catalog-np -n net-lab -o jsonpath='{.spec.ports[0].nodePort}') && curl -fsS "http://10.250.0.1:${NP}/"`
