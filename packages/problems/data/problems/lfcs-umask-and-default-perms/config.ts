import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "lfcs-umask-and-default-perms"

const config: ProblemConfig = {
  id: 98,
  slug: SLUG,
  title: "System-Wide Umask and Default Permissions",
  description:
    "Configure a system-wide default umask of 0027 in /etc/login.defs and /etc/profile.d/umask.sh and verify login shells create files as 640 and directories as 750.",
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
  tags: ["lfcs", "permissions", "umask", "login-defs", "profile"],
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `set -e
sed -i -E 's/^UMASK[[:space:]]+.*/UMASK\\t\\t027/' /etc/login.defs
printf 'umask 0027\\n' > /etc/profile.d/umask.sh
chown root:root /etc/profile.d/umask.sh
chmod 0644 /etc/profile.d/umask.sh`,
    },
    {
      testcase: "all",
      pass: true,
      input: `set -e
sed -i -E 's/^UMASK[[:space:]]+.*/UMASK 0027/' /etc/login.defs
cat <<'EOF' > /etc/profile.d/umask.sh
#!/bin/sh
umask 027
EOF
chmod 0644 /etc/profile.d/umask.sh`,
    },
    {
      // Trap: only updated /etc/login.defs without /etc/profile.d/umask.sh (USERGROUPS_ENAB alters login umask to 0007)
      testcase: "all",
      pass: false,
      input: `set -e
sed -i -E 's/^UMASK[[:space:]]+.*/UMASK\\t\\t027/' /etc/login.defs`,
    },
    {
      // Trap: only created /etc/profile.d/umask.sh without updating /etc/login.defs
      testcase: "all",
      pass: false,
      input: `set -e
printf 'umask 0027\\n' > /etc/profile.d/umask.sh
chmod 0644 /etc/profile.d/umask.sh`,
    },
    {
      // Trap: /etc/profile.d/umask.sh has mode 0600 (unreadable by non-root login shells)
      testcase: "all",
      pass: false,
      input: `set -e
sed -i -E 's/^UMASK[[:space:]]+.*/UMASK\\t\\t027/' /etc/login.defs
printf 'umask 0027\\n' > /etc/profile.d/umask.sh
chmod 0600 /etc/profile.d/umask.sh`,
    },
  ],
}

export default config
