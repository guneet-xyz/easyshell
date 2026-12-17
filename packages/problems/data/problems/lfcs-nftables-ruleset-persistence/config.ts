import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "lfcs-nftables-ruleset-persistence"

const config: ProblemConfig = {
  id: 159,
  slug: SLUG,
  title: "Author and Persist an nftables inet Filter Ruleset",
  description:
    "A peer namespace (client, 10.71.0.2/24) is connected over veth0 (10.71.0.1/24), while local daemons listen on TCP 8080 (public web) and TCP 5432 (database). Author /etc/nftables.conf with table inet filter (input chain default policy drop, allowing lo, ct state established,related, and tcp dport 8080 while dropping tcp dport 5432), load it live with nft -f, and enable nftables.service.",
  difficulty: "medium",
  runtime: "linux-systemd",
  terminal_mode: "pty",
  grading_mode: "live_verify",
  resource_limits: {
    memory_mb: 256,
    cpus: 1,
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
cat <<'EOF' > /etc/nftables.conf
#!/usr/sbin/nft -f
flush ruleset

table inet filter {
  chain input {
    type filter hook input priority 0; policy drop;
    iif "lo" accept
    ct state established,related accept
    tcp dport 8080 accept
    tcp dport 5432 drop
  }
  chain forward {
    type filter hook forward priority 0; policy drop;
  }
  chain output {
    type filter hook output priority 0; policy accept;
  }
}
EOF
nft -c -f /etc/nftables.conf
nft -f /etc/nftables.conf
systemctl enable nftables`,
    },
    {
      // Trap: authored valid /etc/nftables.conf and enabled nftables.service, but forgot to load it live
      testcase: "all",
      pass: false,
      input: `set -e
cat <<'EOF' > /etc/nftables.conf
#!/usr/sbin/nft -f
flush ruleset

table inet filter {
  chain input {
    type filter hook input priority 0; policy drop;
    iif "lo" accept
    ct state established,related accept
    tcp dport 8080 accept
    tcp dport 5432 drop
  }
}
EOF
nft -c -f /etc/nftables.conf
systemctl enable nftables`,
    },
  ],
}

export default config
