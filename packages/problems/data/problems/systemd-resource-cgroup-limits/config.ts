import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "systemd-resource-cgroup-limits"

const config: ProblemConfig = {
  id: 146,
  slug: SLUG,
  title: "Confine a Service with Systemd Cgroup v2 Limits & Sandboxing",
  description:
    "The existing batch-indexer.service daemon is running completely unconfined. Harden and confine it with cgroup v2 resource limits and sandboxing directives (MemoryMax=96M, CPUQuota=50%, TasksMax=32, PrivateTmp=yes, NoNewPrivileges=yes), reload systemd, restart the service, and verify live kernel cgroup v2 enforcement.",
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
  tags: ["services", "security", "operations", "processes"],
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `set -e
mkdir -p /etc/systemd/system/batch-indexer.service.d
cat <<'EOF' > /etc/systemd/system/batch-indexer.service.d/limits.conf
[Service]
MemoryMax=96M
CPUQuota=50%
TasksMax=32
PrivateTmp=yes
NoNewPrivileges=yes
EOF
systemctl daemon-reload
systemctl restart batch-indexer.service`,
    },
    {
      // Trap: applied cgroup limits in unit file, but forgot PrivateTmp/NoNewPrivileges and forgot to restart
      testcase: "all",
      pass: false,
      input: `set -e
mkdir -p /etc/systemd/system/batch-indexer.service.d
cat <<'EOF' > /etc/systemd/system/batch-indexer.service.d/limits.conf
[Service]
MemoryMax=96M
CPUQuota=50%
TasksMax=32
EOF
systemctl daemon-reload`,
    },
  ],
}

export default config
