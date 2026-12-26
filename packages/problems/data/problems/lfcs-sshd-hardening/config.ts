import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "lfcs-sshd-hardening"

const config: ProblemConfig = {
  id: 120,
  slug: SLUG,
  title: "Harden OpenSSH Server Configuration",
  description:
    "Lock down SSH so that only one account can log in, and only with a key.",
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
  tags: ["lfcs", "networking", "security", "services"],
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `set -e
cat <<'EOF' > /etc/ssh/sshd_config.d/99-hardening.conf
Port 2222
PermitRootLogin no
PasswordAuthentication no
PubkeyAuthentication yes
AllowUsers deployops
MaxAuthTries 3
EOF
sshd -t`,
    },
    {
      testcase: "all",
      pass: true,
      input: `set -e
sed -i \
  -e 's/^#Port 22$/Port 2222/' \
  -e 's/^PermitRootLogin .*/PermitRootLogin no/' \
  -e 's/^PasswordAuthentication .*/PasswordAuthentication no/' \
  -e 's/^PubkeyAuthentication .*/PubkeyAuthentication yes/' \
  -e 's/^MaxAuthTries .*/MaxAuthTries 3/' \
  /etc/ssh/sshd_config
printf 'AllowUsers deployops\n' >> /etc/ssh/sshd_config
sshd -t`,
    },
    {
      // Trap: sets PermitRootLogin prohibit-password instead of no and leaves PasswordAuthentication yes
      testcase: "all",
      pass: false,
      input: `set -e
cat <<'EOF' > /etc/ssh/sshd_config.d/99-hardening.conf
Port 2222
PermitRootLogin prohibit-password
PasswordAuthentication yes
PubkeyAuthentication yes
AllowUsers deployops
MaxAuthTries 3
EOF
sshd -t`,
    },
    {
      // Trap: syntax error in drop-in config fails sshd -t
      testcase: "all",
      pass: false,
      input: `cat <<'EOF' > /etc/ssh/sshd_config.d/99-hardening.conf
Port 2222
PermitRootLogin nope
PasswordAuthentication no
PubkeyAuthentication yes
AllowUsers deployops
MaxAuthTries 3
EOF`,
    },
    {
      // Trap: omits AllowUsers deployops and leaves MaxAuthTries at 6
      testcase: "all",
      pass: false,
      input: `set -e
cat <<'EOF' > /etc/ssh/sshd_config.d/99-hardening.conf
Port 2222
PermitRootLogin no
PasswordAuthentication no
PubkeyAuthentication yes
EOF
sshd -t`,
    },
  ],
}

export default config
