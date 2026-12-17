import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "systemd-dependency-ordering-boot"

const config: ProblemConfig = {
  id: 147,
  slug: SLUG,
  title: "Fix Multi-Service Dependency Ordering & Readiness Notification",
  description:
    "A two-service stack (kv-store.service on 127.0.0.1:9401 and order-api.service on 127.0.0.1:9402) fails on startup because order-api starts before kv-store finishes warming up. Configure Type=notify readiness on kv-store.service, wire After=, Requires=, and PartOf=kv-store.service on order-api.service, enable both units, and verify deterministic cold-start ordering.",
  difficulty: "medium",
  runtime: "linux-systemd",
  terminal_mode: "pty",
  grading_mode: "live_verify",
  resource_limits: {
    memory_mb: 512,
    cpus: 1,
    network_mode: "none",
    timeout_ms: 60_000,
  },
  tags: ["services", "troubleshooting", "operations", "processes"],
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `set -e
cat <<'EOF' > /etc/systemd/system/kv-store.service
[Unit]
Description=Local Key-Value Store
After=local-fs.target

[Service]
Type=notify
ExecStart=/usr/local/bin/kv-store --port 9401
Restart=on-failure
RestartSec=2

[Install]
WantedBy=multi-user.target
EOF

cat <<'EOF' > /etc/systemd/system/order-api.service
[Unit]
Description=Order API Service
After=kv-store.service
Requires=kv-store.service
PartOf=kv-store.service

[Service]
Type=simple
ExecStart=/usr/local/bin/order-api --port 9402
Restart=on-failure
RestartSec=2

[Install]
WantedBy=multi-user.target
EOF

systemctl daemon-reload
systemctl enable kv-store.service order-api.service
systemctl stop order-api.service kv-store.service || true
systemctl start order-api.service`,
    },
    {
      // Trap: adds After/Requires on order-api, but leaves Type=simple on kv-store so order-api races warmup and crashes
      testcase: "all",
      pass: false,
      input: `set -e
cat <<'EOF' > /etc/systemd/system/order-api.service
[Unit]
Description=Order API Service
After=kv-store.service
Requires=kv-store.service
PartOf=kv-store.service

[Service]
Type=simple
ExecStart=/usr/local/bin/order-api --port 9402
Restart=no

[Install]
WantedBy=multi-user.target
EOF

systemctl daemon-reload
systemctl enable kv-store.service order-api.service
systemctl restart kv-store.service order-api.service || true`,
    },
  ],
}

export default config
