import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "lfcs-netplan-live-apply"

const config: ProblemConfig = {
  id: 161,
  slug: SLUG,
  title:
    "Configure Static Addressing and Routes Live with Netplan & systemd-networkd",
  description:
    "An unconfigured interface veth-srv is connected to peer namespace peer (10.73.0.10/24, with target subnet 10.73.99.0/24 reachable via 10.73.0.10). Author /etc/netplan/01-static.yaml (mode 0600, renderer: networkd) to assign 10.73.0.2/24, static route 10.73.99.0/24 via 10.73.0.10, and nameserver 10.73.0.10 to veth-srv, then run netplan apply and verify live connectivity.",
  difficulty: "medium",
  runtime: "linux-systemd",
  terminal_mode: "pty",
  grading_mode: "live_verify",
  resource_limits: {
    memory_mb: 384,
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
cat <<'EOF' > /etc/netplan/01-static.yaml
network:
  version: 2
  renderer: networkd
  ethernets:
    veth-srv:
      dhcp4: false
      addresses:
        - 10.73.0.2/24
      routes:
        - to: 10.73.99.0/24
          via: 10.73.0.10
      nameservers:
        addresses:
          - 10.73.0.10
EOF
chmod 0600 /etc/netplan/01-static.yaml
netplan apply
for _ in 1 2 3 4 5 6 7 8 9 10; do
  if ip -4 -br addr show veth-srv | grep -q '10.73.0.2/24'; then
    break
  fi
  sleep 0.5
done`,
    },
    {
      // Trap: authored /etc/netplan/01-static.yaml with world-readable 0644 permissions and forgot to run netplan apply
      testcase: "all",
      pass: false,
      input: `set -e
cat <<'EOF' > /etc/netplan/01-static.yaml
network:
  version: 2
  renderer: networkd
  ethernets:
    veth-srv:
      dhcp4: false
      addresses:
        - 10.73.0.2/24
      routes:
        - to: 10.73.99.0/24
          via: 10.73.0.10
      nameservers:
        addresses:
          - 10.73.0.10
EOF
chmod 0644 /etc/netplan/01-static.yaml`,
    },
  ],
}

export default config
