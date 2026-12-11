import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "lfcs-systemd-service-unit"

const config: ProblemConfig = {
  id: 111,
  slug: SLUG,
  title: "Author and Verify a Systemd Service Unit",
  description:
    "Create /etc/systemd/system/metrics-agent.service for /usr/local/bin/metrics-agent --port 9105 running as user metrics, enable it under multi-user.target.wants, and validate it with systemd-analyze verify.",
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
  tags: ["lfcs", "systemd", "services", "units", "operations"],
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `set -e
cat <<'EOF' > /etc/systemd/system/metrics-agent.service
[Unit]
Description=Internal Metrics Agent
After=network-online.target

[Service]
User=metrics
WorkingDirectory=/var/lib/metrics-agent
ExecStart=/usr/local/bin/metrics-agent --port 9105
Restart=on-failure
RestartSec=5

[Install]
WantedBy=multi-user.target
EOF
mkdir -p /etc/systemd/system/multi-user.target.wants
ln -sf /etc/systemd/system/metrics-agent.service /etc/systemd/system/multi-user.target.wants/metrics-agent.service
systemd-analyze verify /etc/systemd/system/metrics-agent.service`,
    },
    {
      testcase: "all",
      pass: true,
      input: `set -e
cat <<'EOF' > /etc/systemd/system/metrics-agent.service
[Unit]
Description=Metrics Collection Daemon
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=metrics
WorkingDirectory=/var/lib/metrics-agent
ExecStart=/usr/local/bin/metrics-agent --port 9105
Restart=on-failure
RestartSec=5s

[Install]
WantedBy=multi-user.target
EOF
systemctl enable metrics-agent.service
systemd-analyze verify /etc/systemd/system/metrics-agent.service`,
    },
    {
      // Trap: valid unit file, but forgot to enable symlink in multi-user.target.wants
      testcase: "all",
      pass: false,
      input: `set -e
cat <<'EOF' > /etc/systemd/system/metrics-agent.service
[Unit]
Description=Internal Metrics Agent
After=network-online.target

[Service]
User=metrics
WorkingDirectory=/var/lib/metrics-agent
ExecStart=/usr/local/bin/metrics-agent --port 9105
Restart=on-failure
RestartSec=5

[Install]
WantedBy=multi-user.target
EOF
systemd-analyze verify /etc/systemd/system/metrics-agent.service`,
    },
    {
      // Trap: wrong Restart policy (always instead of on-failure) and missing WorkingDirectory
      testcase: "all",
      pass: false,
      input: `set -e
cat <<'EOF' > /etc/systemd/system/metrics-agent.service
[Unit]
Description=Internal Metrics Agent
After=network-online.target

[Service]
User=metrics
ExecStart=/usr/local/bin/metrics-agent --port 9105
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
EOF
ln -sf /etc/systemd/system/metrics-agent.service /etc/systemd/system/multi-user.target.wants/metrics-agent.service`,
    },
    {
      // Trap: copied unit file into multi-user.target.wants instead of creating a symlink
      testcase: "all",
      pass: false,
      input: `set -e
cat <<'EOF' > /etc/systemd/system/metrics-agent.service
[Unit]
Description=Internal Metrics Agent
After=network-online.target

[Service]
User=metrics
WorkingDirectory=/var/lib/metrics-agent
ExecStart=/usr/local/bin/metrics-agent --port 9105
Restart=on-failure
RestartSec=5

[Install]
WantedBy=multi-user.target
EOF
cp /etc/systemd/system/metrics-agent.service /etc/systemd/system/multi-user.target.wants/metrics-agent.service`,
    },
  ],
}

export default config
