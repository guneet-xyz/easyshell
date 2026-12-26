import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "lfcs-ip-routing-and-netns-nat"

const config: ProblemConfig = {
  id: 160,
  slug: SLUG,
  title: "Configure IPv4 Forwarding, Routing, and nftables MASQUERADE NAT",
  description:
    "Turn this machine into a router so that one private network can reach another.",
  difficulty: "hard",
  runtime: "linux-systemd",
  terminal_mode: "pty",
  grading_mode: "live_verify",
  resource_limits: {
    memory_mb: 256,
    cpus: 1,
    network_mode: "none",
    timeout_ms: 60_000,
  },
  tags: ["lfcs", "networking", "operations", "security"],
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `set -e
printf 'net.ipv4.ip_forward = 1\n' > /etc/sysctl.d/99-router.conf
sysctl -p /etc/sysctl.d/99-router.conf
ip -n lan route replace default via 10.72.1.1
cat <<'EOF' > /etc/nftables.conf
#!/usr/sbin/nft -f
flush ruleset

table ip nat {
  chain postrouting {
    type nat hook postrouting priority 100; policy accept;
    oifname "veth-wan" masquerade
  }
}
EOF
nft -f /etc/nftables.conf
systemctl enable nftables`,
    },
    {
      // Trap: enabled ip_forward and added lan default route, but forgot nftables MASQUERADE NAT on veth-wan
      testcase: "all",
      pass: false,
      input: `set -e
printf 'net.ipv4.ip_forward = 1\n' > /etc/sysctl.d/99-router.conf
sysctl -p /etc/sysctl.d/99-router.conf
ip -n lan route replace default via 10.72.1.1`,
    },
  ],
}

export default config
