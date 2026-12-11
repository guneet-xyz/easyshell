#!/usr/bin/env bash
set -euo pipefail

mkdir -p /etc/netplan
chmod 0755 /etc/netplan
rm -f /etc/netplan/60-static-lan.yaml
