import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "lfcs-ufw-host-firewall"

const config: ProblemConfig = {
  id: 158,
  slug: SLUG,
  title: "Configure a Deny-by-Default UFW Host Firewall",
  description:
    "A peer namespace (client, 10.70.0.2/24) is connected to this host via veth0 (10.70.0.1/24), where services listen on TCP ports 2222 (admin), 8443 (https), and 9090 (internal). Configure UFW with default deny incoming and allow outgoing, allow 2222/tcp and 8443/tcp strictly from 10.70.0.0/24, explicitly deny 9090/tcp, and enable UFW persistently.",
  difficulty: "easy",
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
ufw default deny incoming
ufw default allow outgoing
ufw allow from 10.70.0.0/24 to any port 2222 proto tcp
ufw allow from 10.70.0.0/24 to any port 8443 proto tcp
ufw deny 9090/tcp
ufw --force enable
systemctl enable ufw`,
    },
    {
      // Trap: added rules and default policies, but forgot to enable UFW so 9090/tcp remains reachable
      testcase: "all",
      pass: false,
      input: `set -e
ufw default deny incoming
ufw default allow outgoing
ufw allow from 10.70.0.0/24 to any port 2222 proto tcp
ufw allow from 10.70.0.0/24 to any port 8443 proto tcp
ufw deny 9090/tcp`,
    },
  ],
}

export default config
