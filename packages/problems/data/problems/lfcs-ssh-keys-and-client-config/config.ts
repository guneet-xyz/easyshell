import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "lfcs-ssh-keys-and-client-config"

const config: ProblemConfig = {
  id: 121,
  slug: SLUG,
  title: "Generate SSH Keys and Client Config",
  description:
    "Generate a passphrase-less ed25519 SSH keypair for deployops, authorize its public key in authorized_keys with strict permissions, and configure a prod-web host alias in ~/.ssh/config.",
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
  tags: ["lfcs", "networking", "ssh", "keys", "client-config"],
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `set -e
su - deployops -c '
mkdir -p ~/.ssh
chmod 0700 ~/.ssh
ssh-keygen -t ed25519 -N "" -f ~/.ssh/id_ed25519
cat ~/.ssh/id_ed25519.pub > ~/.ssh/authorized_keys
chmod 0600 ~/.ssh/id_ed25519 ~/.ssh/authorized_keys
chmod 0644 ~/.ssh/id_ed25519.pub
cat <<EOF > ~/.ssh/config
Host prod-web
    HostName 10.50.0.12
    User deployops
    Port 2222
    IdentityFile ~/.ssh/id_ed25519
EOF
chmod 0600 ~/.ssh/config
'`,
    },
    {
      testcase: "all",
      pass: true,
      input: `set -e
install -d -m 0700 -o deployops -g deployops /home/deployops/.ssh
ssh-keygen -t ed25519 -N "" -C "deployops@local" -f /home/deployops/.ssh/id_ed25519
cp /home/deployops/.ssh/id_ed25519.pub /home/deployops/.ssh/authorized_keys
cat <<'EOF' > /home/deployops/.ssh/config
Host prod-web
  HostName 10.50.0.12
  User deployops
  Port 2222
  IdentityFile ~/.ssh/id_ed25519
EOF
chown -R deployops:deployops /home/deployops/.ssh
chmod 0600 /home/deployops/.ssh/id_ed25519 /home/deployops/.ssh/authorized_keys /home/deployops/.ssh/config
chmod 0644 /home/deployops/.ssh/id_ed25519.pub`,
    },
    {
      // Trap: generates RSA key instead of ed25519
      testcase: "all",
      pass: false,
      input: `set -e
su - deployops -c '
mkdir -p ~/.ssh && chmod 0700 ~/.ssh
ssh-keygen -t rsa -b 2048 -N "" -f ~/.ssh/id_ed25519
cp ~/.ssh/id_ed25519.pub ~/.ssh/authorized_keys
chmod 0600 ~/.ssh/id_ed25519 ~/.ssh/authorized_keys
cat <<EOF > ~/.ssh/config
Host prod-web
    HostName 10.50.0.12
    User deployops
    Port 2222
    IdentityFile ~/.ssh/id_ed25519
EOF
chmod 0600 ~/.ssh/config
'`,
    },
    {
      // Trap: creates files as root without fixing ownership or strict 0600/0700 permissions
      testcase: "all",
      pass: false,
      input: `set -e
mkdir -p /home/deployops/.ssh
chmod 0755 /home/deployops/.ssh
ssh-keygen -t ed25519 -N "" -f /home/deployops/.ssh/id_ed25519
cp /home/deployops/.ssh/id_ed25519.pub /home/deployops/.ssh/authorized_keys
chmod 0644 /home/deployops/.ssh/authorized_keys
cat <<'EOF' > /home/deployops/.ssh/config
Host prod-web
  HostName 10.50.0.12
  User deployops
  Port 2222
  IdentityFile ~/.ssh/id_ed25519
EOF
chmod 0644 /home/deployops/.ssh/config`,
    },
    {
      // Trap: key has a non-empty passphrase
      testcase: "all",
      pass: false,
      input: `set -e
su - deployops -c '
mkdir -p ~/.ssh && chmod 0700 ~/.ssh
ssh-keygen -t ed25519 -N "topsecret" -f ~/.ssh/id_ed25519
cp ~/.ssh/id_ed25519.pub ~/.ssh/authorized_keys
chmod 0600 ~/.ssh/id_ed25519 ~/.ssh/authorized_keys
cat <<EOF > ~/.ssh/config
Host prod-web
    HostName 10.50.0.12
    User deployops
    Port 2222
    IdentityFile ~/.ssh/id_ed25519
EOF
chmod 0600 ~/.ssh/config
'`,
    },
  ],
}

export default config
