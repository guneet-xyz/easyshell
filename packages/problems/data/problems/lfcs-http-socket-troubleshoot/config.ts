import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "lfcs-http-socket-troubleshoot"

const config: ProblemConfig = {
  id: 127,
  slug: SLUG,
  title: "Troubleshoot Local HTTP Service and Health Checker",
  description:
    "Diagnose a broken health check using ss, nc, and curl, fix the misconfigured /etc/hosts alias for metrics.local and /etc/healthcheck/targets.conf, and save the passing check output.",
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
  tags: ["lfcs", "networking", "http", "curl", "ss", "troubleshooting"],
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `set -e
grep -v 'metrics\\.local' /etc/hosts > /tmp/hosts.fix
printf '127.0.0.1 metrics.local\\n' >> /tmp/hosts.fix
cat /tmp/hosts.fix > /etc/hosts
rm -f /tmp/hosts.fix

cat <<'EOF' > /etc/healthcheck/targets.conf
TARGET_HOST=metrics.local
TARGET_PORT=18090
TARGET_PATH=/healthz
EOF

/usr/local/bin/verify-targets.sh > /var/log/healthcheck/result.txt`,
    },
    {
      testcase: "all",
      pass: true,
      input: `set -e
awk '!/198\\.51\\.100\\.77/' /etc/hosts > /tmp/h
echo '127.0.0.1 metrics.local' >> /tmp/h
cp /tmp/h /etc/hosts
rm -f /tmp/h

sed -i \
  -e 's/^TARGET_PORT=.*/TARGET_PORT=18090/' \
  -e 's|^TARGET_PATH=.*|TARGET_PATH=/healthz|' \
  /etc/healthcheck/targets.conf

/usr/local/bin/verify-targets.sh | tee /var/log/healthcheck/result.txt`,
    },
    {
      // Trap: bypasses /etc/hosts by changing TARGET_HOST to 127.0.0.1 instead of fixing metrics.local
      testcase: "all",
      pass: false,
      input: `set -e
cat <<'EOF' > /etc/healthcheck/targets.conf
TARGET_HOST=127.0.0.1
TARGET_PORT=18090
TARGET_PATH=/healthz
EOF
/usr/local/bin/verify-targets.sh > /var/log/healthcheck/result.txt`,
    },
    {
      // Trap: fixes /etc/hosts and targets.conf but forgets to save output to /var/log/healthcheck/result.txt
      testcase: "all",
      pass: false,
      input: `set -e
grep -v 'metrics\\.local' /etc/hosts > /tmp/hosts.fix
printf '127.0.0.1 metrics.local\\n' >> /tmp/hosts.fix
cat /tmp/hosts.fix > /etc/hosts
rm -f /tmp/hosts.fix

cat <<'EOF' > /etc/healthcheck/targets.conf
TARGET_HOST=metrics.local
TARGET_PORT=18090
TARGET_PATH=/healthz
EOF
/usr/local/bin/verify-targets.sh`,
    },
    {
      // Trap: fakes result.txt without fixing /etc/hosts or targets.conf
      testcase: "all",
      pass: false,
      input: `set -e
printf 'HEALTHCHECK PASS http://metrics.local:18090/healthz\\n' > /var/log/healthcheck/result.txt`,
    },
  ],
}

export default config
