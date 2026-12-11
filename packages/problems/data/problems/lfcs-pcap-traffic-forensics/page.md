# Problem Statement

During a brief traffic spike on an internal edge host, an on-call engineer captured packets into `/srv/captures/incident.pcap`. One external source IP flooded a single destination port with repeated TCP SYN packets amid normal background HTTPS, SSH, and DNS traffic.

Your job is to inspect `/srv/captures/incident.pcap` using `tcpdump` (with `-nn -r` so IP addresses and port numbers are printed numerically) and record the key forensic findings in `/srv/captures/report.txt`. Make all changes inside the live container, then click **Evaluate Environment** to grade your work.

# Requirements

1. **Analyze `/srv/captures/incident.pcap`** without modifying or deleting the capture file:
   - Identify the source IPv4 address that sent the highest number of packets (`TOP_SRC_IP`).
   - Identify the destination port targeted by `TOP_SRC_IP` (`TARGET_PORT`).
   - Count the exact number of packets sent by `TOP_SRC_IP` to `TARGET_PORT` (`PACKET_COUNT`).
2. **Write `/srv/captures/report.txt`** containing these exact `KEY=VALUE` lines (no spaces around `=`):
   ```
   TOP_SRC_IP=<ip>
   TARGET_PORT=<port>
   PACKET_COUNT=<count>
   ```

# Verification Checklist

Before evaluating, verify your setup interactively:

- `tcpdump -nn -r /srv/captures/incident.pcap | head -n 10`
- `cat /srv/captures/report.txt`
