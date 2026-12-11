#!/usr/bin/env bash
set -euo pipefail

mkdir -p /var/log/incidents /srv/triage
rm -f /srv/triage/summary.json

cat <<'EOF' > /var/log/incidents/app.log
Dec 11 03:10:01 prod-app-01 api-gateway[2104]: INFO started request id=req-1001
Dec 11 03:10:12 prod-app-01 checkout-svc[3118]: INFO cart validated cart=8841
Dec 11 03:10:19 prod-app-01 payments-worker[4120]: ERROR failed to charge invoice inv-9001: gateway timeout
Dec 11 03:10:25 prod-app-01 checkout-svc[3118]: ERROR upstream payment timeout cart=8841
Dec 11 03:10:44 prod-app-01 payments-worker[4120]: WARN retrying charge invoice inv-9001 attempt=2
Dec 11 03:11:02 prod-app-01 payments-worker[4120]: ERROR failed to charge invoice inv-9001: gateway timeout
Dec 11 03:11:15 prod-app-01 api-gateway[2104]: ERROR upstream 502 from checkout-svc req=req-1009
Dec 11 03:11:28 prod-app-01 inventory-api[2890]: INFO reserved sku=SKU-402 qty=2
Dec 11 03:11:41 prod-app-01 payments-worker[4120]: ERROR failed to charge invoice inv-9004: connection reset
Dec 11 03:12:03 prod-app-01 checkout-svc[3118]: ERROR failed to finalize order ord-5510
Dec 11 03:12:19 prod-app-01 payments-worker[4120]: ERROR failed to charge invoice inv-9007: gateway timeout
Dec 11 03:12:33 prod-app-01 inventory-api[2890]: ERROR stock lock contention sku=SKU-402
Dec 11 03:12:50 prod-app-01 checkout-svc[3118]: ERROR failed to finalize order ord-5514
Dec 11 03:13:08 prod-app-01 payments-worker[4120]: ERROR failed to charge invoice inv-9010: tls handshake timeout
Dec 11 03:13:21 prod-app-01 api-gateway[2104]: WARN elevated p99 latency=1840ms
Dec 11 03:13:45 prod-app-01 payments-worker[4120]: ERROR failed to charge invoice inv-9012: gateway timeout
Dec 11 03:14:04 prod-app-01 checkout-svc[3118]: ERROR upstream payment timeout cart=8892
Dec 11 03:14:18 prod-app-01 kernel: [148201.430112] java-batch invoked oom-killer: gfp_mask=0x140cca(GFP_HIGHUSER_MOVABLE), order=0, oom_score_adj=0
Dec 11 03:14:22 prod-app-01 kernel: [148201.441209] Out of memory: Killed process 6482 (java-batch) total-vm:2418920kB, anon-rss:1982412kB, file-rss:0kB, shmem-rss:0kB, UID:1004 pgtables:4012kB oom_score_adj:0
Dec 11 03:14:35 prod-app-01 api-gateway[2104]: ERROR upstream 504 from checkout-svc req=req-1042
Dec 11 03:14:51 prod-app-01 payments-worker[4120]: ERROR failed to charge invoice inv-9015: gateway timeout
Dec 11 03:15:10 prod-app-01 payments-worker[4120]: INFO circuit breaker half-open
EOF

cat <<'EOF' > /var/log/incidents/auth.log
Dec 11 03:05:11 prod-app-01 sshd[1810]: Accepted publickey for alice from 10.0.2.15 port 53210 ssh2: ED25519 SHA256:abc123
Dec 11 03:08:40 prod-app-01 sshd[1902]: Invalid user deploy from 203.0.113.45 port 51204
Dec 11 03:08:42 prod-app-01 sshd[1902]: Failed password for invalid user deploy from 203.0.113.45 port 51204 ssh2
Dec 11 03:09:01 prod-app-01 sshd[1915]: Failed password for root from 203.0.113.45 port 51208 ssh2
Dec 11 03:09:14 prod-app-01 sshd[1915]: Failed password for root from 203.0.113.45 port 51208 ssh2
Dec 11 03:10:05 prod-app-01 sshd[1940]: Failed password for backup from 198.51.100.22 port 44190 ssh2
Dec 11 03:11:32 prod-app-01 sshd[1988]: Invalid user admin from 198.51.100.77 port 39812
Dec 11 03:11:33 prod-app-01 sshd[1988]: Failed password for invalid user admin from 198.51.100.77 port 39812 ssh2
Dec 11 03:12:09 prod-app-01 sshd[2004]: Failed password for invalid user deploy from 198.51.100.77 port 39820 ssh2
Dec 11 03:13:00 prod-app-01 sshd[2018]: Accepted publickey for opsuser from 10.0.2.21 port 54012 ssh2: ED25519 SHA256:def456
Dec 11 03:14:02 prod-app-01 sshd[2031]: Failed password for root from 198.51.100.22 port 44199 ssh2
Dec 11 03:15:20 prod-app-01 sshd[2050]: Disconnected from authenticating user root 198.51.100.22 port 44199 [preauth]
EOF

chmod 0644 /var/log/incidents/app.log /var/log/incidents/auth.log
