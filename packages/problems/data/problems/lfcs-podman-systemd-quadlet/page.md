# Problem Statement

Production container workloads on Linux hosts should be managed declaratively by **systemd** rather than ad-hoc `podman run` commands. Podman 4.9+ integrates natively with systemd via **Quadlet** (`/usr/lib/systemd/system-generators/podman-system-generator`), which translates `.container` files in `/etc/containers/systemd/` into real systemd service units automatically on `systemctl daemon-reload`.

Using the pre-cached offline `nginx:1.27-alpine` image and static content in `/srv/quadlet-site/index.html`, author a Quadlet unit **`/etc/containers/systemd/edge-proxy.container`**, generate and start **`edge-proxy.service`**, and confirm automatic crash recovery when the container is killed. Make all changes in the live VM, then click **Evaluate Environment**.

# Requirements

1. **Author `/etc/containers/systemd/edge-proxy.container`**:
   - `[Unit]`: `Description=Edge Proxy Quadlet Container`, `After=local-fs.target`
   - `[Container]`:
     - `Image=docker.io/library/nginx:1.27-alpine`
     - `ContainerName=edge-proxy`
     - `Pull=never`
     - `PublishPort=127.0.0.1:8090:80`
     - `Volume=/srv/quadlet-site:/usr/share/nginx/html:ro,Z`
   - `[Service]`:
     - `Restart=always` (or `Restart=on-failure`)
     - `RestartSec=2`
   - `[Install]`:
     - `WantedBy=multi-user.target`
2. **Generate and start `edge-proxy.service`**:
   - Run `systemctl daemon-reload` so `podman-system-generator` generates `/run/systemd/generator/edge-proxy.service` and wires it into `multi-user.target.wants`.
   - Start `edge-proxy.service` (`systemctl start edge-proxy.service`).
   - _(Note: Quadlet-generated units are enabled via `[Install]` inside the `.container` file + `daemon-reload`, not `systemctl enable`.)_
3. **Verify HTTP delivery and automatic crash recovery**:
   - `curl http://127.0.0.1:8090/` returns `<h1>Quadlet Edge Proxy OK</h1>`.
   - Running `podman kill edge-proxy` causes systemd to restart `edge-proxy.service` automatically within a few seconds.

# Verification Checklist

Before evaluating, confirm generation, service state, HTTP delivery, and crash recovery:

- `ls -la /run/systemd/generator/edge-proxy.service /run/systemd/generator/multi-user.target.wants/edge-proxy.service`
- `systemctl status edge-proxy.service --no-pager`
- `curl -fsS http://127.0.0.1:8090/`
- `podman kill edge-proxy && sleep 3 && systemctl is-active edge-proxy.service && curl -fsS http://127.0.0.1:8090/`
