import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "sre-nginx-tls-cert-mismatch"

const config: ProblemConfig = {
  id: 139,
  slug: SLUG,
  title: "Fix Nginx TLS Certificate & Key Mismatch",
  description:
    "Nginx fails to start on HTTPS port 8443 due to a TLS certificate and private key mismatch. Inspect the candidate certificates under /etc/ssl/sre/ with openssl, point Nginx to the valid matching pair for app.sre.internal, harden the private key to 0600, start Nginx, and verify HTTPS 200 and SAN.",
  difficulty: "hard",
  runtime: "linux-container",
  terminal_mode: "pty",
  grading_mode: "live_verify",
  resource_limits: {
    memory_mb: 256,
    cpus: 0.5,
    network_mode: "none",
    timeout_ms: 60_000,
  },
  tags: ["troubleshooting", "security", "http", "networking"],
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `set -e
chmod 0600 /etc/ssl/sre/prod-app.key
chown root:root /etc/ssl/sre/prod-app.key
sed -i \
  -e 's|/etc/ssl/sre/legacy-mismatch.crt|/etc/ssl/sre/prod-app.crt|' \
  -e 's|/etc/ssl/sre/legacy-mismatch.key|/etc/ssl/sre/prod-app.key|' \
  /etc/nginx/sites-available/secure-app
nginx -t
nginx
curl -kfsS --resolve app.sre.internal:8443:127.0.0.1 https://app.sre.internal:8443/ >/dev/null`,
    },
    {
      // Trap: points Nginx to staging.crt/staging.key (valid matching pair, wrong CN/SAN & cert)
      testcase: "all",
      pass: false,
      input: `set -e
chmod 0600 /etc/ssl/sre/staging.key
sed -i \
  -e 's|/etc/ssl/sre/legacy-mismatch.crt|/etc/ssl/sre/staging.crt|' \
  -e 's|/etc/ssl/sre/legacy-mismatch.key|/etc/ssl/sre/staging.key|' \
  /etc/nginx/sites-available/secure-app
nginx -t
nginx`,
    },
    {
      // Trap: points Nginx to prod-app pair and starts Nginx, but leaves prod-app.key world-readable (0644)
      testcase: "all",
      pass: false,
      input: `set -e
sed -i \
  -e 's|/etc/ssl/sre/legacy-mismatch.crt|/etc/ssl/sre/prod-app.crt|' \
  -e 's|/etc/ssl/sre/legacy-mismatch.key|/etc/ssl/sre/prod-app.key|' \
  /etc/nginx/sites-available/secure-app
nginx -t
nginx`,
    },
  ],
}

export default config
