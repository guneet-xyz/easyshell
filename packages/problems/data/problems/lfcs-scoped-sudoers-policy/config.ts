import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "lfcs-scoped-sudoers-policy"

const config: ProblemConfig = {
  id: 96,
  slug: SLUG,
  title: "Scoped Sudoers Policy",
  description:
    "Create the ops group and user omar, then write a validated /etc/sudoers.d/ops drop-in granting %ops passwordless sudo strictly for /usr/bin/systemctl restart nginx and /usr/bin/journalctl.",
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
  tags: ["lfcs", "users", "groups", "sudo", "sudoers", "security"],
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `set -e
groupadd ops
useradd -m -s /bin/bash -G ops omar
printf '%%ops ALL=(root) NOPASSWD: /usr/bin/systemctl restart nginx, /usr/bin/journalctl\\n' > /etc/sudoers.d/ops
chown root:root /etc/sudoers.d/ops
chmod 0440 /etc/sudoers.d/ops
visudo -cf /etc/sudoers.d/ops`,
    },
    {
      testcase: "all",
      pass: true,
      input: `set -e
groupadd -f ops
useradd -m -s /bin/bash omar
usermod -aG ops omar
cat <<'EOF' > /etc/sudoers.d/ops
%ops ALL=(ALL:ALL) NOPASSWD: /usr/bin/journalctl
%ops ALL=(ALL:ALL) NOPASSWD: /usr/bin/systemctl restart nginx
EOF
chown root:root /etc/sudoers.d/ops
chmod 0440 /etc/sudoers.d/ops
visudo -cf /etc/sudoers.d/ops`,
    },
    {
      // Trap: overly broad NOPASSWD: ALL wildcard
      testcase: "all",
      pass: false,
      input: `set -e
groupadd ops
useradd -m -s /bin/bash -G ops omar
printf '%%ops ALL=(ALL) NOPASSWD: ALL\\n' > /etc/sudoers.d/ops
chown root:root /etc/sudoers.d/ops
chmod 0440 /etc/sudoers.d/ops`,
    },
    {
      // Trap: wildcard /usr/bin/systemctl * or shell escape /bin/bash
      testcase: "all",
      pass: false,
      input: `set -e
groupadd ops
useradd -m -s /bin/bash -G ops omar
printf '%%ops ALL=(root) NOPASSWD: /usr/bin/systemctl *, /usr/bin/journalctl, /bin/bash\\n' > /etc/sudoers.d/ops
chown root:root /etc/sudoers.d/ops
chmod 0440 /etc/sudoers.d/ops`,
    },
    {
      // Trap: wrong file permissions (0644) and syntax error (missing colon after NOPASSWD)
      testcase: "all",
      pass: false,
      input: `set -e
groupadd ops
useradd -m -s /bin/bash -G ops omar
printf '%%ops ALL=(root) NOPASSWD /usr/bin/systemctl restart nginx, /usr/bin/journalctl\\n' > /etc/sudoers.d/ops
chmod 0644 /etc/sudoers.d/ops`,
    },
    {
      // Trap: granted to omar directly instead of %ops group
      testcase: "all",
      pass: false,
      input: `set -e
groupadd ops
useradd -m -s /bin/bash -G ops omar
printf 'omar ALL=(root) NOPASSWD: /usr/bin/systemctl restart nginx, /usr/bin/journalctl\\n' > /etc/sudoers.d/ops
chown root:root /etc/sudoers.d/ops
chmod 0440 /etc/sudoers.d/ops`,
    },
  ],
}

export default config
