import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "lfcs-podman-container-lifecycle"

const config: ProblemConfig = {
  id: 167,
  slug: SLUG,
  title:
    "Run and Configure a Detached Podman Container with Read-Only Bind Mount",
  description:
    "An offline nginx:1.27-alpine image is pre-cached in local Podman storage and static site content lives in /srv/web-content/index.html. Launch a detached Podman container named web-edge publishing 127.0.0.1:8088:80, bind-mounting /srv/web-content to /usr/share/nginx/html read-only, and setting ENV_TIER=prod, then verify live HTTP responses on http://127.0.0.1:8088/.",
  difficulty: "medium",
  runtime: "linux-systemd",
  terminal_mode: "pty",
  grading_mode: "live_verify",
  resource_limits: {
    memory_mb: 512,
    cpus: 1,
    network_mode: "none",
    timeout_ms: 90_000,
  },
  tags: ["lfcs", "operations", "services", "networking"],
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `set -e
podman run -d --name web-edge \
  --pull=never \
  -p 127.0.0.1:8088:80 \
  -v /srv/web-content:/usr/share/nginx/html:ro,Z \
  -e ENV_TIER=prod \
  nginx:1.27-alpine
for _ in 1 2 3 4 5 6 7 8 9 10; do
  if curl -fsS --max-time 2 http://127.0.0.1:8088/ >/dev/null 2>&1; then
    break
  fi
  sleep 0.5
done`,
    },
    {
      // Trap: launched web-edge with ENV_TIER=prod and port 8088, but mounted /srv/web-content read-write (omitted :ro)
      testcase: "all",
      pass: false,
      input: `set -e
podman run -d --name web-edge \
  --pull=never \
  -p 127.0.0.1:8088:80 \
  -v /srv/web-content:/usr/share/nginx/html \
  -e ENV_TIER=prod \
  nginx:1.27-alpine`,
    },
  ],
}

export default config
