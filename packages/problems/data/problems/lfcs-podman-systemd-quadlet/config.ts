import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "lfcs-podman-systemd-quadlet"

const config: ProblemConfig = {
  id: 169,
  slug: SLUG,
  title: "Manage an Auto-Healing Podman Container with a Systemd Quadlet Unit",
  description:
    "Configure a native Podman systemd Quadlet unit at /etc/containers/systemd/edge-proxy.container using the pre-cached offline nginx:1.27-alpine image, container name edge-proxy, port 127.0.0.1:8090:80, read-only volume /srv/quadlet-site:/usr/share/nginx/html:ro,Z, Restart=always, and WantedBy=multi-user.target. Reload systemd so podman-system-generator creates edge-proxy.service, start it, and verify automatic crash recovery when podman kill terminates the container.",
  difficulty: "hard",
  runtime: "linux-systemd",
  terminal_mode: "pty",
  grading_mode: "live_verify",
  resource_limits: {
    memory_mb: 512,
    cpus: 1,
    network_mode: "none",
    timeout_ms: 90_000,
  },
  tags: ["lfcs", "services", "operations", "troubleshooting"],
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `set -e
mkdir -p /etc/containers/systemd
cat <<'EOF' > /etc/containers/systemd/edge-proxy.container
[Unit]
Description=Edge Proxy Quadlet Container
After=local-fs.target

[Container]
Image=docker.io/library/nginx:1.27-alpine
ContainerName=edge-proxy
Pull=never
PublishPort=127.0.0.1:8090:80
Volume=/srv/quadlet-site:/usr/share/nginx/html:ro,Z

[Service]
Restart=always
RestartSec=2

[Install]
WantedBy=multi-user.target
EOF
systemctl daemon-reload
systemctl start edge-proxy.service
for _ in 1 2 3 4 5 6 7 8 9 10; do
  if curl -fsS --max-time 2 http://127.0.0.1:8090/ >/dev/null 2>&1; then
    break
  fi
  sleep 0.5
done`,
    },
    {
      // Trap: started edge-proxy manually via podman run instead of authoring a Quadlet unit under /etc/containers/systemd/
      testcase: "all",
      pass: false,
      input: `set -e
podman run -d --name edge-proxy \
  --pull=never \
  -p 127.0.0.1:8090:80 \
  -v /srv/quadlet-site:/usr/share/nginx/html:ro,Z \
  nginx:1.27-alpine`,
    },
  ],
}

export default config
