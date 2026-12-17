#!/usr/bin/env bash
set -euo pipefail

mkdir -p /usr/local/bin /usr/local/sbin /etc/systemd/system/multi-user.target.wants

cat <<'EOF' > /etc/telemetry-api.conf
BIND_HOST=127.0.0.1
BIND_PORT=8888
EOF
chmod 0644 /etc/telemetry-api.conf

cat <<'EOF' > /usr/local/bin/easyshell-telemetry-api.py
#!/usr/bin/env python3
import os
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

HOST = os.environ.get("BIND_HOST", "127.0.0.1")
PORT = int(os.environ.get("BIND_PORT", "8888"))
PAYLOAD = b'{"status":"healthy","service":"telemetry-api"}\n'


class HealthHandler(BaseHTTPRequestHandler):
    def do_GET(self) -> None:
        if self.path == "/health":
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(PAYLOAD)))
            self.end_headers()
            self.wfile.write(PAYLOAD)
        else:
            self.send_response(404)
            self.end_headers()

    def log_message(self, format: str, *args: object) -> None:
        pass


ThreadingHTTPServer((HOST, PORT), HealthHandler).serve_forever()
EOF
chmod 0755 /usr/local/bin/easyshell-telemetry-api.py

cat <<'EOF' > /etc/systemd/system/telemetry-api.service
[Unit]
Description=Internal Telemetry Health API
After=local-fs.target
Before=easyshell-vm-agent.service

[Service]
Type=simple
EnvironmentFile=/etc/telemetry-api.conf
ExecStart=/usr/bin/python3 /usr/local/bin/easyshell-telemetry-api.py
Restart=always
RestartSec=1

[Install]
WantedBy=multi-user.target
EOF
chmod 0644 /etc/systemd/system/telemetry-api.service
ln -sf /etc/systemd/system/telemetry-api.service /etc/systemd/system/multi-user.target.wants/telemetry-api.service

cat <<'EOF' > /usr/local/sbin/easyshell-lab-init.sh
#!/bin/sh
set -eu

if ! ip netns list | awk '{print $1}' | grep -qx probe; then
  ip netns add probe
fi

if ! ip link show veth-mon >/dev/null 2>&1; then
  ip link add veth-mon type veth peer name veth-probe
  ip link set veth-probe netns probe
fi

ip addr replace 10.74.0.1/24 dev veth-mon
ip link set veth-mon up
ip -n probe link set lo up
ip -n probe addr replace 10.74.0.2/24 dev veth-probe
ip -n probe link set veth-probe up

if [ ! -f /var/lib/easyshell-triage-init.done ]; then
  nft flush ruleset 2>/dev/null || true
  nft -f - <<'NFT'
table inet triage {
  chain input {
    type filter hook input priority 0; policy accept;
    iifname "veth-mon" tcp dport 8888 drop
  }
}
NFT
  mkdir -p /var/lib
  : > /var/lib/easyshell-triage-init.done
fi
EOF
chmod 0700 /usr/local/sbin/easyshell-lab-init.sh

cat <<'EOF' > /etc/systemd/system/easyshell-lab-init.service
[Unit]
Description=EasyShell Lab Live Packet Triage Topology
After=local-fs.target
Before=easyshell-probe-client.service easyshell-vm-agent.service

[Service]
Type=oneshot
RemainAfterExit=yes
ExecStart=/usr/local/sbin/easyshell-lab-init.sh

[Install]
WantedBy=multi-user.target
EOF
chmod 0644 /etc/systemd/system/easyshell-lab-init.service
ln -sf /etc/systemd/system/easyshell-lab-init.service /etc/systemd/system/multi-user.target.wants/easyshell-lab-init.service

cat <<'EOF' > /usr/local/sbin/easyshell-probe-loop.sh
#!/bin/sh
while true; do
  ip netns exec probe curl -fsS --max-time 1 http://10.74.0.1:8888/health >/dev/null 2>&1 || true
  sleep 1
done
EOF
chmod 0755 /usr/local/sbin/easyshell-probe-loop.sh

cat <<'EOF' > /etc/systemd/system/easyshell-probe-client.service
[Unit]
Description=EasyShell Periodic Health Probe Client (probe netns)
After=easyshell-lab-init.service
Requires=easyshell-lab-init.service

[Service]
Type=simple
ExecStart=/usr/local/sbin/easyshell-probe-loop.sh
Restart=always
RestartSec=1

[Install]
WantedBy=multi-user.target
EOF
chmod 0644 /etc/systemd/system/easyshell-probe-client.service
ln -sf /etc/systemd/system/easyshell-probe-client.service /etc/systemd/system/multi-user.target.wants/easyshell-probe-client.service
