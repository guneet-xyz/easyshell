import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "lfcs-chrony-and-timedatectl"

const config: ProblemConfig = {
  id: 163,
  slug: SLUG,
  title: "Configure System Timezone and Chrony NTP Time Synchronization",
  description:
    "Switch a server to UTC, keep its clock in sync and share the time with other machines.",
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
  tags: ["lfcs", "networking", "services", "operations"],
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `set -e
timedatectl set-timezone UTC
cat <<'EOF' > /etc/chrony/chrony.conf
pool 0.pool.ntp.org iburst
driftfile /var/lib/chrony/chrony.drift
makestep 1 3
local stratum 10
allow 10.0.0.0/8
EOF
chronyd -p >/dev/null
systemctl enable --now chrony`,
    },
    {
      // Trap: switched timezone to UTC and started chrony, but forgot local stratum 10 / allow 10.0.0.0/8 and forgot to enable chrony
      testcase: "all",
      pass: false,
      input: `set -e
timedatectl set-timezone UTC
systemctl start chrony`,
    },
  ],
}

export default config
