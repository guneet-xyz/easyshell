# Problem Statement

Host interface **`veth-srv`** is unconfigured and wired to isolated namespace `peer` (`10.73.0.10/24`), which also hosts routed subnet **`10.73.99.0/24`** (`10.73.99.1/24`). Configure **`veth-srv`** via Netplan (`systemd-networkd`) and apply it live.

# Requirements

- Create **`/etc/netplan/01-static.yaml`** with mode **`0600`**, Netplan `version: 2`, and `renderer: networkd`, configuring **`ethernets.veth-srv`**:
  - `dhcp4: false`
  - Static IPv4 address **`10.73.0.2/24`**
  - Static route **`10.73.99.0/24`** via **`10.73.0.10`**
  - Nameserver **`10.73.0.10`**
- Apply the configuration live so **`systemd-networkd`** is active, `/run/systemd/network/10-netplan-veth-srv.network` is generated, and `veth-srv` has `10.73.0.2/24` and route `10.73.99.0/24 via 10.73.0.10`.
- Both **`10.73.0.10`** and **`10.73.99.1`** must be reachable over ICMP ping.
