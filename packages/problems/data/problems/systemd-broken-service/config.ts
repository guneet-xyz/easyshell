import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "systemd-broken-service"

const config: ProblemConfig = {
  id: 142,
  slug: SLUG,
  title: "Diagnose and Repair a Broken Systemd Service",
  description:
    "An internal metrics collector daemon (/usr/local/bin/metrics-collector) has a broken systemd unit at /etc/systemd/system/metrics-collector.service. Diagnose the failures with systemctl and journalctl, fix User, WorkingDirectory, ExecStart, and Restart=on-failure, reload systemd, enable and start the service, and verify crash recovery.",
  difficulty: "easy",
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
cat <<'EOF' > /etc/systemd/system/metrics-collector.service
[Unit]
Description=Internal Metrics Collector Daemon
After=local-fs.target

[Service]
Type=simple
User=metrics
WorkingDirectory=/var/lib/metrics-collector
ExecStart=/usr/local/bin/metrics-collector --port 9108
Restart=on-failure
RestartSec=2

[Install]
WantedBy=multi-user.target
EOF
systemctl daemon-reload
systemctl enable --now metrics-collector.service`,
    },
    {
      // Trap: fixed unit and started service, but left Restart=no and forgot to enable
      testcase: "all",
      pass: false,
      input: `set -e
cat <<'EOF' > /etc/systemd/system/metrics-collector.service
[Unit]
Description=Internal Metrics Collector Daemon
After=local-fs.target

[Service]
Type=simple
User=metrics
WorkingDirectory=/var/lib/metrics-collector
ExecStart=/usr/local/bin/metrics-collector --port 9108
Restart=no

[Install]
WantedBy=multi-user.target
EOF
systemctl daemon-reload
systemctl start metrics-collector.service`,
    },
  ],
}

export default config
