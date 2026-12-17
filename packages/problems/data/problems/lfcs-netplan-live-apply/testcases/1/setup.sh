#!/usr/bin/env bash
set -euo pipefail

mkdir -p /usr/local/sbin /etc/netplan /etc/systemd/system/multi-user.target.wants

# Unmask systemd-networkd (and udevd so netplan apply + networkd initialize veth-srv cleanly).
rm -f /etc/systemd/system/systemd-networkd.service \
      /etc/systemd/system/systemd-networkd.socket \
      /etc/systemd/system/systemd-udevd.service \
      /etc/systemd/system/systemd-udevd-kernel.socket \
      /etc/systemd/system/systemd-udevd-control.socket

ln -sf /lib/systemd/system/systemd-networkd.service /etc/systemd/system/multi-user.target.wants/systemd-networkd.service

# Remove any default netplan YAML so the learner creates /etc/netplan/01-static.yaml cleanly.
rm -f /etc/netplan/*.yaml

cat <<'EOF' > /usr/local/sbin/easyshell-lab-init.sh
#!/bin/sh
set -eu

if ! ip netns list | awk '{print $1}' | grep -qx peer; then
  ip netns add peer
fi

if ! ip link show veth-srv >/dev/null 2>&1; then
  ip link add veth-srv type veth peer name veth-peer
  ip link set veth-peer netns peer
fi

ip -n peer link set lo up
ip -n peer addr replace 10.73.0.10/24 dev veth-peer
ip -n peer addr replace 10.73.99.1/24 dev lo
ip -n peer link set veth-peer up
ip link set veth-srv up
EOF
chmod 0700 /usr/local/sbin/easyshell-lab-init.sh

cat <<'EOF' > /etc/systemd/system/easyshell-lab-init.service
[Unit]
Description=EasyShell Lab Netplan Peer Namespace Topology
After=local-fs.target
Before=systemd-networkd.service easyshell-vm-agent.service

[Service]
Type=oneshot
RemainAfterExit=yes
ExecStart=/usr/local/sbin/easyshell-lab-init.sh

[Install]
WantedBy=multi-user.target
EOF
chmod 0644 /etc/systemd/system/easyshell-lab-init.service
ln -sf /etc/systemd/system/easyshell-lab-init.service /etc/systemd/system/multi-user.target.wants/easyshell-lab-init.service
