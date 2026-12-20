# Problem Statement

During a traffic spike, an engineer captured packets in **`/srv/captures/incident.pcap`**, where one external source IP flooded a single destination port with TCP SYN packets amid normal traffic. Analyze the capture and record your findings.

# Requirements

- Inspect **`/srv/captures/incident.pcap`** without modifying or deleting it.
- Write **`/srv/captures/report.txt`** containing these exact `KEY=VALUE` lines (no spaces around `=`):
  - `TOP_SRC_IP=<ip>` — source IPv4 address that sent the highest number of packets
  - `TARGET_PORT=<port>` — destination port targeted by `TOP_SRC_IP`
  - `PACKET_COUNT=<count>` — exact number of packets sent by `TOP_SRC_IP` to `TARGET_PORT`
