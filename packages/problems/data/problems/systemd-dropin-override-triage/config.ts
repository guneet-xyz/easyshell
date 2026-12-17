import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "systemd-dropin-override-triage"

const config: ProblemConfig = {
  id: 144,
  slug: SLUG,
  title: "Triage a Crash-Looping Service with Systemd Drop-In Overrides",
  description:
    "A vendor-managed service (/usr/lib/systemd/system/api-worker.service) is crash-looping due to a missing environment variable, too-low LimitNOFILE and MemoryMax limits, and a missing /run/api-worker directory. Diagnose via journalctl and fix it strictly using a drop-in override (/etc/systemd/system/api-worker.service.d/override.conf) without editing the vendor unit.",
  difficulty: "hard",
  runtime: "linux-systemd",
  terminal_mode: "pty",
  grading_mode: "live_verify",
  resource_limits: {
    memory_mb: 512,
    cpus: 1,
    network_mode: "none",
    timeout_ms: 60_000,
  },
  tags: ["services", "troubleshooting", "operations", "security"],
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `set -e
mkdir -p /etc/systemd/system/api-worker.service.d
cat <<'EOF' > /etc/systemd/system/api-worker.service.d/override.conf
[Service]
Environment="API_WORKER_MODE=production"
LimitNOFILE=4096
MemoryMax=128M
ExecStartPre=/bin/mkdir -p /run/api-worker
EOF
systemctl daemon-reload
systemctl restart api-worker.service`,
    },
    {
      // Trap: edits vendor unit /usr/lib/systemd/system/api-worker.service directly instead of using a drop-in
      testcase: "all",
      pass: false,
      input: `set -e
cat <<'EOF' > /usr/lib/systemd/system/api-worker.service
[Unit]
Description=Vendor API Worker Daemon
After=local-fs.target

[Service]
Type=simple
Environment="API_WORKER_MODE=production"
ExecStartPre=/bin/mkdir -p /run/api-worker
ExecStart=/usr/local/bin/api-worker --port 9200
LimitNOFILE=4096
MemoryMax=128M
Restart=on-failure
RestartSec=1

[Install]
WantedBy=multi-user.target
EOF
systemctl daemon-reload
systemctl restart api-worker.service`,
    },
  ],
}

export default config
