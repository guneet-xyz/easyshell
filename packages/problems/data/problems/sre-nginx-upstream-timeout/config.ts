import { cp } from "fs/promises"

import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "sre-nginx-upstream-timeout"

const config: ProblemConfig = {
  id: 136,
  slug: SLUG,
  title: "Resolve Nginx 504 Gateway Timeout",
  description:
    "Daily report generation at /api/reports/daily takes ~2.2 seconds on the upstream reports:8080 service, causing Nginx to return 504 Gateway Timeout with proxy_read_timeout 1s. Diagnose the error logs, raise the upstream timeouts to at least 10s, reload Nginx, and verify HTTP 200 end-to-end.",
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
    alias: "reports",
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
sed -i \
  -e 's/proxy_connect_timeout 1s;/proxy_connect_timeout 5s;/' \
  -e 's/proxy_send_timeout 1s;/proxy_send_timeout 15s;/' \
  -e 's/proxy_read_timeout 1s;/proxy_read_timeout 15s;/' \
  /etc/nginx/sites-available/reports
nginx -t
nginx -s reload
sleep 0.3
curl -fsS --max-time 8 http://127.0.0.1:8080/api/reports/daily >/dev/null`,
    },
    {
      // Trap: raises proxy_read_timeout to 5s (passes 2.2s request, violates >= 10s SLA policy)
      testcase: "all",
      pass: false,
      input: `set -e
sed -i 's/proxy_read_timeout 1s;/proxy_read_timeout 5s;/' /etc/nginx/sites-available/reports
nginx -t
nginx -s reload`,
    },
    {
      // Trap: raises proxy_connect_timeout only while leaving proxy_read_timeout at 1s (still 504)
      testcase: "all",
      pass: false,
      input: `set -e
sed -i 's/proxy_connect_timeout 1s;/proxy_connect_timeout 15s;/' /etc/nginx/sites-available/reports
nginx -t
nginx -s reload`,
    },
  ],
}

export default config
