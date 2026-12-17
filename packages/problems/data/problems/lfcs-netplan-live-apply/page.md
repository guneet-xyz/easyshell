# Problem Statement

This VM has an unconfigured interface **`veth-srv`** wired directly to an isolated peer namespace `peer` (`10.73.0.10/24`), which also hosts the routed subnet `10.73.99.0/24` (with `10.73.99.1/24` bound on its loopback).

Author a Netplan v2 configuration using `systemd-networkd` and apply it live with `netplan apply` so `veth-srv` receives its static IPv4 address, static route, and DNS resolver. Make all changes in the live VM, then click **Evaluate Environment**.

# Requirements

1. **Author `/etc/netplan/01-static.yaml` with strict permissions (`0600`)**:
   - Use Netplan `version: 2` and `renderer: networkd`.
   - Under `ethernets.veth-srv`:
     - Disable DHCP (`dhcp4: false`).
     - Assign static IPv4 address `10.73.0.2/24`.
     - Add static route `to: 10.73.99.0/24` via `10.73.0.10`.
     - Configure nameserver `10.73.0.10`.
   - Set file permissions to `0600` (`chmod 0600 /etc/netplan/01-static.yaml`).
2. **Apply live via `netplan apply`**:
   - Run `netplan apply` so `systemd-networkd` generates `/run/systemd/network/10-netplan-veth-srv.network` and configures `veth-srv` live.
3. **Verify live addressing, routing, and reachability**:
   - `ip -4 -br addr show veth-srv` shows `10.73.0.2/24`.
   - `ip route show 10.73.99.0/24` shows `via 10.73.0.10`.
   - `ping -c 1 10.73.0.10` and `ping -c 1 10.73.99.1` succeed.

# Verification Checklist

Before evaluating, confirm permissions, `systemd-networkd` status, live routes, and reachability:

- `stat -c '%a %n' /etc/netplan/01-static.yaml`
- `systemctl is-active systemd-networkd`
- `ip -4 -br addr show veth-srv && ip route show 10.73.99.0/24`
- `ping -c 1 10.73.0.10 && ping -c 1 10.73.99.1`
