import { cp } from "fs/promises"

import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "sre-nginx-502-bad-upstream"

const config: ProblemConfig = {
  id: 134,
  slug: SLUG,
  title: "Triage Nginx 502 Bad Gateway",
  description:
    "Users report HTTP 502 Bad Gateway errors from the checkout reverse proxy on 127.0.0.1:8080. Inspect Nginx logs and configuration, fix the broken upstream port pointing at the isolated backend service, reload Nginx, and verify live traffic.",
  difficulty: "easy",
  runtime: "linux-container",
  terminal_mode: "pty",
  grading_mode: "live_verify",
  resource_limits: {
    memory_mb: 256,
    cpus: 0.5,
    network_mode: "none",
    timeout_ms: 60_000,
  },
  sidecar: {
    alias: "backend",
    memory_mb: 32,
    cpus: 0.1,
    pids_limit: 64,
    read_only: true,
    verify_via_admin_sock: true,
  },
  tags: ["troubleshooting", "services", "networking", "http"],
  testcases: [
    {
      id: 1,
      public: true,
      sidecarSetup: async ({ image_dir, problem_dir }) => {
        await cp(`${problem_dir}/daemon`, `${image_dir}/daemon`, {
          recursive: true,
        })
        return `
RUN apk add --no-cache go
COPY daemon /src/daemon
RUN CGO_ENABLED=0 go build -C /src/daemon -ldflags="-s -w" -o /sidecar
`
      },
    },
  ],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `set -e
sed -i 's/backend:9090/backend:8080/g' /etc/nginx/sites-available/checkout
nginx -t
nginx -s reload
sleep 0.3
curl -fsS http://127.0.0.1:8080/healthz >/dev/null
curl -fsS http://127.0.0.1:8080/api/orders >/dev/null`,
    },
    {
      // Trap: edited config and ran nginx -t, but forgot to reload nginx
      testcase: "all",
      pass: false,
      input: `set -e
sed -i 's/backend:9090/backend:8080/g' /etc/nginx/sites-available/checkout
nginx -t`,
    },
    {
      // Trap: faked static 200 JSON in Nginx without actually proxying to sidecar backend:8080
      testcase: "all",
      pass: false,
      input: `set -e
cat <<'EOF' > /etc/nginx/sites-available/checkout
server {
    listen 127.0.0.1:8080;
    server_name localhost;
    location /healthz {
        default_type application/json;
        return 200 '{"status":"ok","service":"checkout-backend"}';
    }
    location /api/orders {
        default_type application/json;
        return 200 '{"service":"checkout-backend","orders":[{"id":"ord-1001","status":"paid"}]}';
    }
}
EOF
nginx -t
nginx -s reload`,
    },
  ],
}

export default config
