import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "lfcs-pam-resource-limits"

const config: ProblemConfig = {
  id: 99,
  slug: SLUG,
  title: "PAM Resource Limits (limits.d)",
  description:
    "Create the appworkers group and appuser account, then configure /etc/security/limits.d/app-limits.conf with clean soft/hard nofile, nproc, and core limits.",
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
  tags: ["lfcs", "pam", "limits", "users", "groups", "security"],
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `set -e
groupadd appworkers
useradd -m -s /bin/bash -G appworkers appuser
cat <<'EOF' > /etc/security/limits.d/app-limits.conf
@appworkers soft nofile 4096
@appworkers hard nofile 8192
@appworkers hard nproc 256
appuser hard core 0
EOF
chown root:root /etc/security/limits.d/app-limits.conf
chmod 0644 /etc/security/limits.d/app-limits.conf`,
    },
    {
      testcase: "all",
      pass: true,
      input: `set -e
groupadd -f appworkers
useradd -m -s /bin/bash appuser
usermod -aG appworkers appuser
cat <<'EOF' > /etc/security/limits.d/app-limits.conf
# Resource limits for application worker processes
@appworkers\tsoft\tnofile\t4096
@appworkers\thard\tnofile\t8192
@appworkers\thard\tnproc\t256
appuser\t\thard\tcore\t0
EOF
chmod 0644 /etc/security/limits.d/app-limits.conf`,
    },
    {
      // Trap: omitted @ prefix on group appworkers (treated as user instead of group)
      testcase: "all",
      pass: false,
      input: `set -e
groupadd appworkers
useradd -m -s /bin/bash -G appworkers appuser
cat <<'EOF' > /etc/security/limits.d/app-limits.conf
appworkers soft nofile 4096
appworkers hard nofile 8192
appworkers hard nproc 256
appuser hard core 0
EOF
chmod 0644 /etc/security/limits.d/app-limits.conf`,
    },
    {
      // Trap: duplicate conflicting entries for @appworkers soft nofile
      testcase: "all",
      pass: false,
      input: `set -e
groupadd appworkers
useradd -m -s /bin/bash -G appworkers appuser
cat <<'EOF' > /etc/security/limits.d/app-limits.conf
@appworkers soft nofile 1024
@appworkers soft nofile 4096
@appworkers hard nofile 8192
@appworkers hard nproc 256
appuser hard core 0
EOF
chmod 0644 /etc/security/limits.d/app-limits.conf`,
    },
    {
      // Trap: swapped soft/hard nofile values (soft 8192 > hard 4096)
      testcase: "all",
      pass: false,
      input: `set -e
groupadd appworkers
useradd -m -s /bin/bash -G appworkers appuser
cat <<'EOF' > /etc/security/limits.d/app-limits.conf
@appworkers soft nofile 8192
@appworkers hard nofile 4096
@appworkers hard nproc 256
appuser hard core 0
EOF
chmod 0644 /etc/security/limits.d/app-limits.conf`,
    },
  ],
}

export default config
