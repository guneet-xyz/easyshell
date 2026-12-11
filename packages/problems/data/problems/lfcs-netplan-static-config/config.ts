import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "lfcs-netplan-static-config"

const config: ProblemConfig = {
  id: 125,
  slug: SLUG,
  title: "Author Static Netplan v2 Configuration",
  description:
    "Write a valid Netplan v2 YAML file at /etc/netplan/60-static-lan.yaml with static IPv4 addressing, default route, DNS nameservers, search domain, and strict 0600 permissions.",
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
  tags: ["lfcs", "networking", "netplan", "yaml", "static-ip"],
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `set -e
cat <<'EOF' > /etc/netplan/60-static-lan.yaml
network:
  version: 2
  renderer: networkd
  ethernets:
    eth0:
      dhcp4: false
      addresses:
        - 192.168.50.25/24
      routes:
        - to: default
          via: 192.168.50.1
      nameservers:
        search:
          - corp.internal
        addresses:
          - 1.1.1.1
          - 9.9.9.9
EOF
chown root:root /etc/netplan/60-static-lan.yaml
chmod 0600 /etc/netplan/60-static-lan.yaml`,
    },
    {
      testcase: "all",
      pass: true,
      input: `set -e
cat <<'EOF' > /etc/netplan/60-static-lan.yaml
network:
  version: 2
  ethernets:
    eth0:
      dhcp4: no
      addresses: [192.168.50.25/24]
      routes:
        - to: 0.0.0.0/0
          via: 192.168.50.1
      nameservers:
        addresses: [1.1.1.1, 9.9.9.9]
        search: [corp.internal]
EOF
chmod 0600 /etc/netplan/60-static-lan.yaml`,
    },
    {
      // Trap: world-readable permissions 0644 instead of 0600
      testcase: "all",
      pass: false,
      input: `set -e
cat <<'EOF' > /etc/netplan/60-static-lan.yaml
network:
  version: 2
  ethernets:
    eth0:
      dhcp4: false
      addresses:
        - 192.168.50.25/24
      routes:
        - to: default
          via: 192.168.50.1
      nameservers:
        search: [corp.internal]
        addresses: [1.1.1.1, 9.9.9.9]
EOF
chmod 0644 /etc/netplan/60-static-lan.yaml`,
    },
    {
      // Trap: uses deprecated gateway4 instead of routes and omits /24 CIDR prefix
      testcase: "all",
      pass: false,
      input: `set -e
cat <<'EOF' > /etc/netplan/60-static-lan.yaml
network:
  version: 2
  ethernets:
    eth0:
      dhcp4: false
      addresses:
        - 192.168.50.25
      gateway4: 192.168.50.1
      nameservers:
        search: [corp.internal]
        addresses: [1.1.1.1, 9.9.9.9]
EOF
chmod 0600 /etc/netplan/60-static-lan.yaml`,
    },
    {
      // Trap: invalid YAML syntax (tab indentation)
      testcase: "all",
      pass: false,
      input: `set -e
printf 'network:\n\tversion: 2\n\tethernets:\n\t\teth0:\n\t\t\tdhcp4: false\n' > /etc/netplan/60-static-lan.yaml
chmod 0600 /etc/netplan/60-static-lan.yaml`,
    },
  ],
}

export default config
