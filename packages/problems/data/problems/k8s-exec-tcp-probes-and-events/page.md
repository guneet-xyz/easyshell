# Problem Statement

Deployment **`tcp-worker`** in namespace **`probes-lab`** (`nginx:1.27-alpine`) fails readiness and keeps restarting due to broken **`tcpSocket`** and **`exec`** probes. Diagnose the Pod events and repair the Deployment without removing either probe type.

# Requirements

- Fix **`readinessProbe`** on Deployment **`tcp-worker`** to keep a **`tcpSocket`** probe targeting port **`80`**.
- Preserve the **`exec`** **`livenessProbe`** checking **`/tmp/healthy`** (do not delete, switch probe types, or create the file inside the probe command).
- Update the **`tcp-worker`** Pod template so container startup declaratively creates **`/tmp/healthy`** before or alongside Nginx (`nginx:1.27-alpine`, `imagePullPolicy: Never`).
- Ensure **`tcp-worker`** reaches **`1/1`** Ready with **`0`** restarts on the active Pod, **`/tmp/healthy`** exists inside the container, and HTTP **`200`** is served on port **`80`**.

# Environment

- Airgapped cluster with pre-loaded images (`busybox:1.36`, `nginx:1.27-alpine`, `alpine:3.21`): set **`imagePullPolicy: Never`** on every container.
