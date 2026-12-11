import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "lfcs-logrotate-policy"

const config: ProblemConfig = {
  id: 113,
  slug: SLUG,
  title: "Configure and Test a Logrotate Policy",
  description:
    "Create /etc/logrotate.d/payments-api for /var/log/payments-api/*.log with daily rotation, 14-day retention, delayed compression, and 0640 payments:adm creation permissions, validate with logrotate -d, and execute a forced rotation.",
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
  tags: ["lfcs", "logrotate", "logging", "maintenance", "operations"],
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `set -e
cat <<'EOF' > /etc/logrotate.d/payments-api
/var/log/payments-api/*.log {
    daily
    rotate 14
    compress
    delaycompress
    missingok
    notifempty
    create 0640 payments adm
}
EOF
chown root:root /etc/logrotate.d/payments-api
chmod 0644 /etc/logrotate.d/payments-api
logrotate -d /etc/logrotate.d/payments-api >/dev/null
logrotate -f /etc/logrotate.d/payments-api`,
    },
    {
      testcase: "all",
      pass: true,
      input: `set -e
cat <<'EOF' > /etc/logrotate.d/payments-api
/var/log/payments-api/*.log {
  daily
  rotate 14
  missingok
  notifempty
  compress
  delaycompress
  create 640 payments adm
}
EOF
chmod 644 /etc/logrotate.d/payments-api
logrotate -f /etc/logrotate.d/payments-api`,
    },
    {
      // Trap: valid config written and dry-run tested, but forced rotation was never executed
      testcase: "all",
      pass: false,
      input: `set -e
cat <<'EOF' > /etc/logrotate.d/payments-api
/var/log/payments-api/*.log {
    daily
    rotate 14
    compress
    delaycompress
    missingok
    notifempty
    create 0640 payments adm
}
EOF
chmod 0644 /etc/logrotate.d/payments-api
logrotate -d /etc/logrotate.d/payments-api >/dev/null`,
    },
    {
      // Trap: missing delaycompress and wrong rotate count (7 instead of 14)
      testcase: "all",
      pass: false,
      input: `set -e
cat <<'EOF' > /etc/logrotate.d/payments-api
/var/log/payments-api/*.log {
    daily
    rotate 7
    compress
    missingok
    notifempty
    create 0640 payments adm
}
EOF
chmod 0644 /etc/logrotate.d/payments-api
logrotate -f /etc/logrotate.d/payments-api`,
    },
    {
      // Trap: wrong create permissions (0644 root root instead of 0640 payments adm)
      testcase: "all",
      pass: false,
      input: `set -e
cat <<'EOF' > /etc/logrotate.d/payments-api
/var/log/payments-api/*.log {
    daily
    rotate 14
    compress
    delaycompress
    missingok
    notifempty
    create 0644 root root
}
EOF
chmod 0644 /etc/logrotate.d/payments-api
logrotate -f /etc/logrotate.d/payments-api`,
    },
  ],
}

export default config
