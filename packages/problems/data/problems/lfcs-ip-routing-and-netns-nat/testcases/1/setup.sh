#!/usr/bin/env bash
set -euo pipefail

mkdir -p /usr/local/sbin /etc/systemd/system/multi-user.target.wants

rm -f /etc/systemd/system/sysinit.target.wants/nftables.service \
      /etc/systemd/system/multi-user.target.wants/nftables.service

cat <<'EOF' > /usr/local/sbin/easyshell-whoami-httpd.py
#!/usr/bin/env python3
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer


class WhoamiHandler(BaseHTTPRequestHandler):
    def do_GET(self) -> None:
        if self.path == "/whoami":
            body = f"client_ip={self.client_address[0]}\n".encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "text/plain; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
        else:
            self.send_response(404)
            self.end_headers()

    def log_message(self, format: str, *args: object) -> None:
        pass


server = ThreadingHTTPServer(("10.72.2.2", 8080), WhoamiHandler)
server.serve_forever()
EOF
chmod 0755 /usr/local/sbin/easyshell-whoami-httpd.py

cat <<'EOF' > /usr/local/sbin/easyshell-lab-init.sh
#!/bin/sh
set -eu

for ns in lan wan; do
  if ! ip netns list | awk '{print $1}' | grep -qx "$ns"; then
    ip netns add "$ns"
  fi
done

if ! ip link show veth-lan >/dev/null 2>&1; then
  ip link add veth-lan type veth peer name veth-lan-p
  ip link set veth-lan-p netns lan
fi
ip addr replace 10.72.1.1/24 dev veth-lan
ip link set veth-lan up
ip -n lan link set lo up
ip -n lan addr replace 10.72.1.2/24 dev veth-lan-p
ip -n lan link set veth-lan-p up

if ! ip link show veth-wan >/dev/null 2>&1; then
  ip link add veth-wan type veth peer name veth-wan-p
  ip link set veth-wan-p netns wan
fi
ip addr replace 10.72.2.1/24 dev veth-wan
ip link set veth-wan up
ip -n wan link set lo up
ip -n wan addr replace 10.72.2.2/24 dev veth-wan-p
ip -n wan link set veth-wan-p up

if [ ! -f /var/lib/easyshell-router-init.done ]; then
  sysctl -q -w net.ipv4.ip_forward=0
  nft flush ruleset 2>/dev/null || true
  ip -n lan route del default 2>/dev/null || true
  ip -n wan route del default 2>/dev/null || true
  mkdir -p /var/lib
  : > /var/lib/easyshell-router-init.done
fi
EOF
chmod 0700 /usr/local/sbin/easyshell-lab-init.sh

cat <<'EOF' > /etc/systemd/system/easyshell-lab-init.service
[Unit]
Description=EasyShell Lab Router Namespace Topology (lan & wan)
After=local-fs.target
Before=easyshell-wan-httpd.service easyshell-vm-agent.service

[Service]
Type=oneshot
RemainAfterExit=yes
ExecStart=/usr/local/sbin/easyshell-lab-init.sh

[Install]
WantedBy=multi-user.target
EOF
chmod 0644 /etc/systemd/system/easyshell-lab-init.service
ln -sf /etc/systemd/system/easyshell-lab-init.service /etc/systemd/system/multi-user.target.wants/easyshell-lab-init.service

cat <<'EOF' > /etc/systemd/system/easyshell-wan-httpd.service
[Unit]
Description=EasyShell WAN Namespace Whoami HTTP Service (10.72.2.2:8080)
After=easyshell-lab-init.service
Requires=easyshell-lab-init.service
Before=easyshell-vm-agent.service

[Service]
Type=simple
ExecStart=/usr/sbin/ip netns exec wan /usr/bin/python3 /usr/local/sbin/easyshell-whoami-httpd.py
Restart=always
RestartSec=1

[Install]
WantedBy=multi-user.target
EOF
chmod 0644 /etc/systemd/system/easyshell-wan-httpd.service
ln -sf /etc/systemd/system/easyshell-wan-httpd.service /etc/systemd/system/multi-user.target.wants/easyshell-wan-httpd.service
