import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "lfcs-sysctl-kernel-tuning"

const config: ProblemConfig = {
  id: 164,
  slug: SLUG,
  title: "Persist and Apply Production Kernel Parameters with sysctl",
  description:
    "Tune kernel runtime parameters for a production workload by persisting net.core.somaxconn=4096, vm.swappiness=10, fs.file-max=2097152, and net.ipv4.tcp_syncookies=1 in /etc/sysctl.d/99-production.conf and applying them live so both the drop-in file and /proc/sys reflect every target value.",
  difficulty: "easy",
  runtime: "linux-systemd",
  terminal_mode: "pty",
  grading_mode: "live_verify",
  resource_limits: {
    memory_mb: 256,
    cpus: 1,
    network_mode: "none",
    timeout_ms: 60_000,
  },
  tags: ["lfcs", "operations", "security", "troubleshooting"],
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `set -e
cat <<'EOF' > /etc/sysctl.d/99-production.conf
net.core.somaxconn = 4096
vm.swappiness = 10
fs.file-max = 2097152
net.ipv4.tcp_syncookies = 1
EOF
sysctl -p /etc/sysctl.d/99-production.conf`,
    },
    {
      // Trap: applied all four kernel parameters live with sysctl -w, but forgot to persist them in /etc/sysctl.d/99-production.conf
      testcase: "all",
      pass: false,
      input: `set -e
sysctl -w net.core.somaxconn=4096 vm.swappiness=10 fs.file-max=2097152 net.ipv4.tcp_syncookies=1`,
    },
  ],
}

export default config
