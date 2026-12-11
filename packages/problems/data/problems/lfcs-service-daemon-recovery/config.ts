import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "lfcs-service-daemon-recovery"

const config: ProblemConfig = {
  id: 118,
  slug: SLUG,
  title: "Recover a Broken Local Service Daemon",
  description:
    "Diagnose and fix four planted defects preventing /usr/local/bin/inventory-daemon from starting (invalid port config, stale lockfile, wrong log directory ownership, and non-executable helper script), start it as invsvc, and verify http://127.0.0.1:18080/health.",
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
  tags: [
    "lfcs",
    "services",
    "daemons",
    "troubleshooting",
    "http",
    "operations",
  ],
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `set -e
sed -i 's/^PORT=.*/PORT=18080/' /etc/inventory/daemon.conf
rm -f /run/inventory/daemon.lock
chown -R invsvc:invsvc /var/log/inventory
chmod 0755 /usr/local/lib/inventory/preflight-check.sh
sudo -u invsvc /usr/local/bin/inventory-daemon --daemon
sleep 0.5
curl -fsS http://127.0.0.1:18080/health`,
    },
    {
      testcase: "all",
      pass: true,
      input: `set -e
cat <<'EOF' > /etc/inventory/daemon.conf
HOST=127.0.0.1
PORT=18080
LOG_FILE=/var/log/inventory/daemon.log
LOCK_FILE=/run/inventory/daemon.lock
EOF
rm -f /run/inventory/daemon.lock
chown -R invsvc:invsvc /var/log/inventory
chmod +x /usr/local/lib/inventory/preflight-check.sh
nohup su -s /bin/bash invsvc -c '/usr/local/bin/inventory-daemon' </dev/null >/dev/null 2>&1 &
sleep 0.5
curl -fsS http://127.0.0.1:18080/health`,
    },
    {
      // Trap: fixed all 4 defects, but started inventory-daemon as root instead of invsvc
      testcase: "all",
      pass: false,
      input: `set -e
sed -i 's/^PORT=.*/PORT=18080/' /etc/inventory/daemon.conf
rm -f /run/inventory/daemon.lock
chown -R invsvc:invsvc /var/log/inventory
chmod 0755 /usr/local/lib/inventory/preflight-check.sh
/usr/local/bin/inventory-daemon --daemon
sleep 0.5`,
    },
    {
      // Trap: fixed all 4 defects, but forgot to start inventory-daemon
      testcase: "all",
      pass: false,
      input: `set -e
sed -i 's/^PORT=.*/PORT=18080/' /etc/inventory/daemon.conf
rm -f /run/inventory/daemon.lock
chown -R invsvc:invsvc /var/log/inventory
chmod 0755 /usr/local/lib/inventory/preflight-check.sh`,
    },
    {
      // Trap: left stale lockfile / wrong config and ran a fake server instead of inventory-daemon
      testcase: "all",
      pass: false,
      input: `set -e
nohup su -s /bin/bash invsvc -c 'python3 -c "
from http.server import BaseHTTPRequestHandler, HTTPServer
class H(BaseHTTPRequestHandler):
    def do_GET(self):
        self.send_response(200)
        self.end_headers()
        self.wfile.write(b\"{\\\"status\\\":\\\"ok\\\"}\")
HTTPServer((\"127.0.0.1\", 18080), H).serve_forever()
"' </dev/null >/dev/null 2>&1 &
sleep 0.5`,
    },
  ],
}

export default config
