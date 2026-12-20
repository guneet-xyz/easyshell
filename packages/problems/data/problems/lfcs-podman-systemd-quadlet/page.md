# Problem Statement

Declaratively manage an Nginx container serving **`/srv/quadlet-site/index.html`** using a **Podman Quadlet** unit at **`/etc/containers/systemd/edge-proxy.container`** backed by `systemd` with automatic crash recovery.

# Requirements

- Create **`/etc/containers/systemd/edge-proxy.container`**:
  - `[Unit]`: `Description=` and `After=local-fs.target`
  - `[Container]`: `Image=docker.io/library/nginx:1.27-alpine`, `ContainerName=edge-proxy`, `Pull=never`, `PublishPort=127.0.0.1:8090:80`, and `Volume=/srv/quadlet-site:/usr/share/nginx/html:ro,Z`
  - `[Service]`: `Restart=always` (or `on-failure`) and `RestartSec=2`
  - `[Install]`: `WantedBy=multi-user.target`
- Reload `systemd` so Quadlet generates `/run/systemd/generator/edge-proxy.service` (linked in `multi-user.target.wants`) and start **`edge-proxy.service`** so container **`edge-proxy`** runs with a read-only mount.
- **`GET http://127.0.0.1:8090/`** must serve **`<h1>Quadlet Edge Proxy OK</h1>`**, and killing container `edge-proxy` must trigger automatic `systemd` restart and HTTP recovery.

# Environment

- Airgapped VM with `docker.io/library/nginx:1.27-alpine` pre-cached (`Pull=never`). Quadlet units enable via `[Install]` + daemon reload rather than `systemctl enable`.
