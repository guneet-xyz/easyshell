#!/usr/bin/env bash
set -euo pipefail

mkdir -p /usr/local/sbin /etc/systemd/system/multi-user.target.wants

# Start with nftables disabled and an empty/default ruleset so the learner authors and persists it.
rm -f /etc/systemd/system/sysinit.target.wants/nftables.service \
      /etc/systemd/system/multi-user.target.wants/nftables.service

cat <<'EOF' > /etc/nftables.conf
#!/usr/sbin/nft -f
flush ruleset
EOF
chmod 0644 /etc/nftables.conf

cat <<'EOF' > /usr/local/sbin/easyshell-port-listener.py
#!/usr/bin/env python3
import socket
import threading

PORTS = {
    8080: b"PUBLIC-8080-OK\n",
    5432: b"DB-5432-SECRET\n",
}


def serve_port(port: int, payload: bytes) -> None:
    srv = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    srv.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    srv.bind(("0.0.0.0", port))
    srv.listen(16)
    while True:
        conn, _ = srv.accept()
        try:
            conn.sendall(payload)
        except OSError:
            pass
        finally:
            conn.close()


for port, payload in PORTS.items():
    t = threading.Thread(target=serve_port, args=(port, payload), daemon=True)
    t.start()

threading.Event().wait()
EOF
chmod 0755 /usr/local/sbin/easyshell-port-listener.py

cat <<'EOF' > /etc/systemd/system/easyshell-demo-ports.service
[Unit]
Description=EasyShell Demo TCP Services (8080, 5432)
After=local-fs.target
Before=easyshell-vm-agent.service

[Service]
Type=simple
ExecStart=/usr/bin/python3 /usr/local/sbin/easyshell-port-listener.py
Restart=always
RestartSec=1

[Install]
WantedBy=multi-user.target
EOF
chmod 0644 /etc/systemd/system/easyshell-demo-ports.service
ln -sf /etc/systemd/system/easyshell-demo-ports.service /etc/systemd/system/multi-user.target.wants/easyshell-demo-ports.service

cat <<'EOF' > /usr/local/sbin/easyshell-lab-init.sh
#!/bin/sh
set -eu

if ! ip netns list | awk '{print $1}' | grep -qx client; then
  ip netns add client
fi

if ! ip link show veth0 >/dev/null 2>&1; then
  ip link add veth0 type veth peer name veth-client
  ip link set veth-client netns client
fi

ip addr replace 10.71.0.1/24 dev veth0
ip link set veth0 up

ip -n client link set lo up
ip -n client addr replace 10.71.0.2/24 dev veth-client
ip -n client link set veth-client up

if [ ! -f /var/lib/easyshell-nft-init.done ]; then
  nft flush ruleset 2>/dev/null || true
  mkdir -p /var/lib
  : > /var/lib/easyshell-nft-init.done
fi
EOF
chmod 0700 /usr/local/sbin/easyshell-lab-init.sh

cat <<'EOF' > /etc/systemd/system/easyshell-lab-init.service
[Unit]
Description=EasyShell Lab nftables Peer Namespace Topology
After=local-fs.target
Before=easyshell-vm-agent.service

[Service]
Type=oneshot
RemainAfterExit=yes
ExecStart=/usr/local/sbin/easyshell-lab-init.sh

[Install]
WantedBy=multi-user.target
EOF
chmod 0644 /etc/systemd/system/easyshell-lab-init.service
ln -sf /etc/systemd/system/easyshell-lab-init.service /etc/systemd/system/multi-user.target.wants/easyshell-lab-init.service
