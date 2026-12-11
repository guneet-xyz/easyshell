# Problem Statement

An Ubuntu 24.04 server is being migrated from DHCP to a static LAN configuration on interface `eth0`. Because this lab runs in an isolated container without live network interfaces or `systemd-networkd`, your task is to author and validate the Netplan v2 YAML file cleanly on disk (do not run `netplan apply`).

Make all changes inside the live container, then click **Evaluate Environment** to grade your work.

# Requirements

1. **Create `/etc/netplan/60-static-lan.yaml`**:
   - Owned by `root:root`.
   - Strict file permissions `0600` (required by Netplan to avoid world-readable config warnings).
   - Valid YAML syntax (spaces only—no tabs).
2. **Configure Netplan v2 settings for `eth0`**:
   - `network.version`: `2`
   - `network.ethernets.eth0.dhcp4`: `false`
   - `network.ethernets.eth0.addresses`: include `192.168.50.25/24`
   - `network.ethernets.eth0.routes`: include a default route (`to: default` or `to: 0.0.0.0/0`) with `via: 192.168.50.1` (use modern `routes:` syntax, not deprecated `gateway4`)
   - `network.ethernets.eth0.nameservers.addresses`: include `1.1.1.1` and `9.9.9.9`
   - `network.ethernets.eth0.nameservers.search`: include `corp.internal`

# Verification Checklist

Before evaluating, verify your setup interactively:

- `stat -c '%a %U:%G %n' /etc/netplan/60-static-lan.yaml`
- `python3 -c 'import yaml, pprint; pprint.pprint(yaml.safe_load(open("/etc/netplan/60-static-lan.yaml")))'`
