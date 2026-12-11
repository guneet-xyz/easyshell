import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "lfcs-env-and-profile-setup"

const config: ProblemConfig = {
  id: 115,
  slug: SLUG,
  title: "Configure System-Wide Environment and Login Profile",
  description:
    "Configure persistent system-wide environment variables via /etc/profile.d/ops-env.sh (adding /opt/ops-tools/bin to PATH, OPS_ENV=production, EDITOR=/usr/bin/vim) and /etc/environment (APP_REGION=us-east-1), verified in a fresh login shell.",
  difficulty: "easy",
  runtime: "linux-container",
  terminal_mode: "pty",
  grading_mode: "live_verify",
  resource_limits: {
    memory_mb: 256,
    cpus: 0.5,
    network_mode: "none",
    timeout_ms: 60_000,
  },
  tags: ["lfcs", "environment", "profile", "shell", "operations"],
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `set -e
cat <<'EOF' > /etc/profile.d/ops-env.sh
export PATH="/opt/ops-tools/bin:$PATH"
export OPS_ENV=production
export EDITOR=/usr/bin/vim
EOF
chown root:root /etc/profile.d/ops-env.sh
chmod 0644 /etc/profile.d/ops-env.sh
echo 'APP_REGION=us-east-1' >> /etc/environment`,
    },
    {
      testcase: "all",
      pass: true,
      input: `set -e
cat <<'EOF' > /etc/profile.d/ops-env.sh
case ":$PATH:" in
  *:/opt/ops-tools/bin:*) ;;
  *) PATH="$PATH:/opt/ops-tools/bin" ;;
esac
OPS_ENV="production"
EDITOR="/usr/bin/vim"
export PATH OPS_ENV EDITOR
EOF
chmod 644 /etc/profile.d/ops-env.sh
printf 'APP_REGION="us-east-1"\n' >> /etc/environment`,
    },
    {
      // Trap: overwrote PATH completely instead of appending/prepending to $PATH
      testcase: "all",
      pass: false,
      input: `set -e
cat <<'EOF' > /etc/profile.d/ops-env.sh
export PATH="/opt/ops-tools/bin"
export OPS_ENV=production
export EDITOR=/usr/bin/vim
EOF
chmod 0644 /etc/profile.d/ops-env.sh
echo 'APP_REGION=us-east-1' >> /etc/environment`,
    },
    {
      // Trap: used shell 'export' keyword inside /etc/environment (invalid for pam_env)
      testcase: "all",
      pass: false,
      input: `set -e
cat <<'EOF' > /etc/profile.d/ops-env.sh
export PATH="/opt/ops-tools/bin:$PATH"
export OPS_ENV=production
export EDITOR=/usr/bin/vim
EOF
chmod 0644 /etc/profile.d/ops-env.sh
echo 'export APP_REGION=us-east-1' >> /etc/environment`,
    },
    {
      // Trap: set variables without exporting them and made ops-env.sh 0600 (unreadable by non-root users)
      testcase: "all",
      pass: false,
      input: `set -e
cat <<'EOF' > /etc/profile.d/ops-env.sh
PATH="/opt/ops-tools/bin:$PATH"
OPS_ENV=production
EDITOR=/usr/bin/vim
EOF
chmod 0600 /etc/profile.d/ops-env.sh
echo 'APP_REGION=us-east-1' >> /etc/environment`,
    },
  ],
}

export default config
