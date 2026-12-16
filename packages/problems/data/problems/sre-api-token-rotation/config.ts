import { cp, writeFile } from "fs/promises"

import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "sre-api-token-rotation"
const ROTATED_TOKEN = "inv_live_9f8e7d6c5b4a3210fedcba9876543210"

const config: ProblemConfig = {
  id: 138,
  slug: SLUG,
  title: "Recover Inventory Sync After API Token Rotation",
  description:
    "The scheduled inventory sync script /usr/local/bin/sync-inventory.sh is failing with HTTP 401 Unauthorized after an API token rotation, and /etc/inventory/api.env has overly permissive 0644 permissions. Rotate API_TOKEN using /etc/inventory/new-token.secret, lock api.env to 0600, and execute a verified sync to api:4000.",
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
  tags: ["troubleshooting", "security", "http", "operations"],
  testcases: [
    {
      id: 1,
      public: true,
      sidecarSetup: async ({ image_dir, problem_dir }) => {
        await cp(`${problem_dir}/daemon`, `${image_dir}/daemon`, {
          recursive: true,
        })
        await writeFile(
          `${image_dir}/daemon/data.json`,
          JSON.stringify({
            active_token: ROTATED_TOKEN,
            expected_host: "prod-node-01",
            expected_region: "us-east-1",
            expected_skus: [
              { sku: "srv-web-01", count: 4 },
              { sku: "srv-db-01", count: 2 },
            ],
          }),
        )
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
NEW_TOKEN="$(tr -d ' \t\r\n' < /etc/inventory/new-token.secret)"
cat <<EOF > /etc/inventory/api.env
API_URL=http://api:4000/v1/sync
API_TOKEN=\${NEW_TOKEN}
EOF
chown root:root /etc/inventory/api.env
chmod 0600 /etc/inventory/api.env
/usr/local/bin/sync-inventory.sh`,
    },
    {
      // Trap: rotates token and runs sync successfully, but leaves /etc/inventory/api.env at 0644
      testcase: "all",
      pass: false,
      input: `set -e
NEW_TOKEN="$(tr -d ' \t\r\n' < /etc/inventory/new-token.secret)"
sed -i "s|^API_TOKEN=.*|API_TOKEN=\${NEW_TOKEN}|" /etc/inventory/api.env
/usr/local/bin/sync-inventory.sh`,
    },
    {
      // Trap: rotates token, locks 0600, fakes /var/log/inventory-sync.log, but never actually calls api:4000
      testcase: "all",
      pass: false,
      input: `set -e
NEW_TOKEN="$(tr -d ' \t\r\n' < /etc/inventory/new-token.secret)"
sed -i "s|^API_TOKEN=.*|API_TOKEN=\${NEW_TOKEN}|" /etc/inventory/api.env
chmod 0600 /etc/inventory/api.env
echo '2026-12-16T00:00:00Z status=200 body={"status":"synced","host":"prod-node-01","items_synced":2}' >> /var/log/inventory-sync.log`,
    },
  ],
}

export default config
