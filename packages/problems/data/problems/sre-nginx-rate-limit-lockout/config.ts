import { cp } from "fs/promises"

import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "sre-nginx-rate-limit-lockout"

const config: ProblemConfig = {
  id: 137,
  slug: SLUG,
  title: "Tune Overzealous Nginx Rate Limiting",
  description:
    "An overzealous Nginx limit_req_zone (1r/m, no burst) is causing HTTP 503 lockouts during normal 5-request page loads against /api/items. Inspect the error logs, tune the rate limit to a healthy sustained rate with burst and nodelay while keeping rate limiting active, reload Nginx, and verify bursts succeed.",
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
    alias: "api",
    memory_mb: 32,
    cpus: 0.1,
    pids_limit: 64,
    read_only: true,
    verify_via_admin_sock: true,
  },
  tags: ["troubleshooting", "services", "http", "operations"],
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
sed -i 's/rate=1r\\/m;/rate=10r\\/s;/' /etc/nginx/conf.d/ratelimit.conf
sed -i 's/limit_req zone=api_limit;/limit_req zone=api_limit burst=10 nodelay;/' /etc/nginx/sites-available/catalog
nginx -t
nginx -s reload
sleep 0.3
for i in 1 2 3 4 5; do
  curl -fsS http://127.0.0.1:8080/api/items >/dev/null
done`,
    },
    {
      // Minimum valid bounds (5r/s, burst=5 nodelay) immediately followed by 5 burst curls
      // before verification runs, proving leaky-bucket drain idempotency.
      testcase: "all",
      pass: true,
      input: `set -e
sed -i 's/rate=1r\\/m;/rate=5r\\/s;/' /etc/nginx/conf.d/ratelimit.conf
sed -i 's/limit_req zone=api_limit;/limit_req zone=api_limit burst=5 nodelay;/' /etc/nginx/sites-available/catalog
nginx -t
nginx -s reload
sleep 0.3
for i in 1 2 3 4 5; do
  curl -fsS http://127.0.0.1:8080/api/items >/dev/null
done`,
    },
    {
      // Trap: deletes limit_req completely instead of keeping rate limiting active
      testcase: "all",
      pass: false,
      input: `set -e
sed -i '/limit_req/d' /etc/nginx/sites-available/catalog
nginx -t
nginx -s reload`,
    },
    {
      // Trap: raises rate to 10r/s but omits burst and nodelay, so rapid bursts still 503
      testcase: "all",
      pass: false,
      input: `set -e
sed -i 's/rate=1r\\/m;/rate=10r\\/s;/' /etc/nginx/conf.d/ratelimit.conf
nginx -t
nginx -s reload`,
    },
  ],
}

export default config
