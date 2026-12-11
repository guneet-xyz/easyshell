import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "lfcs-pcap-traffic-forensics"

const config: ProblemConfig = {
  id: 128,
  slug: SLUG,
  title: "Analyze Packet Capture with tcpdump",
  description:
    "Inspect /srv/captures/incident.pcap with tcpdump to identify the top source IP, targeted destination port, and matching packet count, and write the findings to /srv/captures/report.txt.",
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
  tags: ["lfcs", "networking", "tcpdump", "pcap", "forensics"],
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `set -e
top_ip=$(tcpdump -nn -r /srv/captures/incident.pcap 2>/dev/null | awk '$2 == "IP" { sub(/\\.[0-9]+$/, "", $3); print $3 }' | sort | uniq -c | sort -nr | awk 'NR==1 { print $2 }')
top_port=$(tcpdump -nn -r /srv/captures/incident.pcap "src host $top_ip" 2>/dev/null | awk '$2 == "IP" { sub(/:$/, "", $5); n=split($5, a, "."); print a[n] }' | sort | uniq -c | sort -nr | awk 'NR==1 { print $2 }')
pkt_count=$(tcpdump -nn -r /srv/captures/incident.pcap "src host $top_ip and dst port $top_port" 2>/dev/null | wc -l | tr -d '[:space:]')
cat <<EOF > /srv/captures/report.txt
TOP_SRC_IP=$top_ip
TARGET_PORT=$top_port
PACKET_COUNT=$pkt_count
EOF`,
    },
    {
      testcase: "all",
      pass: true,
      input: `set -e
count=$(tcpdump -nn -r /srv/captures/incident.pcap 'src host 192.0.2.44 and dst port 8443' 2>/dev/null | wc -l | tr -d '[:space:]')
printf 'TOP_SRC_IP=192.0.2.44\\nTARGET_PORT=8443\\nPACKET_COUNT=%s\\n' "$count" > /srv/captures/report.txt`,
    },
    {
      // Trap: writes total capture packet count (55) instead of packets from TOP_SRC_IP to TARGET_PORT (37)
      testcase: "all",
      pass: false,
      input: `set -e
cat <<'EOF' > /srv/captures/report.txt
TOP_SRC_IP=192.0.2.44
TARGET_PORT=8443
PACKET_COUNT=55
EOF`,
    },
    {
      // Trap: records destination IP (10.40.0.15) instead of source IP (192.0.2.44)
      testcase: "all",
      pass: false,
      input: `set -e
cat <<'EOF' > /srv/captures/report.txt
TOP_SRC_IP=10.40.0.15
TARGET_PORT=8443
PACKET_COUNT=37
EOF`,
    },
    {
      // Trap: includes spaces around '=' breaking strict KEY=VALUE format
      testcase: "all",
      pass: false,
      input: `set -e
cat <<'EOF' > /srv/captures/report.txt
TOP_SRC_IP = 192.0.2.44
TARGET_PORT = 8443
PACKET_COUNT = 37
EOF`,
    },
  ],
}

export default config
