import { cp } from "fs/promises"

import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "sre-nginx-proxy-headers"

const config: ProblemConfig = {
  id: 135,
  slug: SLUG,
  title: "Fix Dropped Reverse Proxy Headers",
  description:
    "The upstream portal API at app:8080 rejects proxied requests with HTTP 403 because Nginx rewrites Host and drops X-Real-IP, X-Forwarded-For, and X-Forwarded-Proto. Repair the reverse proxy headers, reload Nginx, and verify live end-to-end traffic.",
  difficulty: "medium",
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
    alias: "app",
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
cat <<'EOF' > /etc/nginx/sites-available/portal
server {
    listen 127.0.0.1:8080;
    server_name portal.internal;

    access_log /var/log/nginx/portal-access.log;
    error_log /var/log/nginx/error.log warn;

    location / {
        proxy_pass http://app:8080;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
EOF
nginx -t
nginx -s reload
sleep 0.3
curl -fsS -H "Host: portal.internal" http://127.0.0.1:8080/api/profile >/dev/null`,
    },
    {
      // Trap: overwrites X-Forwarded-For with $remote_addr instead of appending via $proxy_add_x_forwarded_for
      testcase: "all",
      pass: false,
      input: `set -e
cat <<'EOF' > /etc/nginx/sites-available/portal
server {
    listen 127.0.0.1:8080;
    server_name portal.internal;

    location / {
        proxy_pass http://app:8080;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $remote_addr;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
EOF
nginx -t
nginx -s reload`,
    },
    {
      // Trap: fixes Host only, leaving X-Real-IP / X-Forwarded-For / X-Forwarded-Proto missing
      testcase: "all",
      pass: false,
      input: `set -e
cat <<'EOF' > /etc/nginx/sites-available/portal
server {
    listen 127.0.0.1:8080;
    server_name portal.internal;

    location / {
        proxy_pass http://app:8080;
        proxy_set_header Host $host;
    }
}
EOF
nginx -t
nginx -s reload`,
    },
  ],
}

export default config
