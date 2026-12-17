import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "lfcs-live-tcpdump-and-ss-triage"

const config: ProblemConfig = {
  id: 162,
  slug: SLUG,
  title: "Live Packet & Socket Triage with tcpdump, ss, and nftables",
  description:
    "A periodic health probe from peer namespace probe (10.74.0.2/24 -> 10.74.0.1:8888/health over veth-mon) is failing. Use tcpdump and ss to diagnose BOTH faults—a hidden nftables drop rule blocking port 8888 on veth-mon and telemetry-api.service bound only to 127.0.0.1 in /etc/telemetry-api.conf—fix both issues, and capture live verified port-8888 traffic to /var/tmp/fixed.pcap.",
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
  tags: ["lfcs", "networking", "troubleshooting", "security"],
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `set -e
nft delete table inet triage
sed -i 's/^BIND_HOST=.*/BIND_HOST=0.0.0.0/' /etc/telemetry-api.conf
systemctl restart telemetry-api.service
timeout 10 tcpdump -ni veth-mon -c 6 -w /var/tmp/fixed.pcap tcp port 8888`,
    },
    {
      // Trap: fixed telemetry-api bind address to 0.0.0.0 and captured packets, but missed the nftables drop rule
      testcase: "all",
      pass: false,
      input: `set -e
sed -i 's/^BIND_HOST=.*/BIND_HOST=0.0.0.0/' /etc/telemetry-api.conf
systemctl restart telemetry-api.service
timeout 5 tcpdump -ni veth-mon -c 2 -w /var/tmp/fixed.pcap tcp port 8888 || true`,
    },
  ],
}

export default config
