# Problem Statement

This VM is wired as a two-interface Linux router connecting two isolated peer network namespaces:

- **`lan` namespace**: `veth-lan-p` (`10.72.1.2/24`) ↔ host **`veth-lan`** (`10.72.1.1/24`)
- **`wan` namespace**: `veth-wan-p` (`10.72.2.2/24`) ↔ host **`veth-wan`** (`10.72.2.1/24`)

Inside the `wan` namespace, an HTTP server listens on **`10.72.2.2:8080`** and responds on `GET /whoami` with the source IP address of the incoming connection (`client_ip=<ip>`). Crucially, `wan` has **no route** back to `10.72.1.0/24`, so packets from `lan` only receive replies when source-NATted (`MASQUERADE`) behind the router's `veth-wan` address (`10.72.2.1`).

Configure IPv4 forwarding, add the missing default route in `lan`, and persist an `nftables` `MASQUERADE` NAT rule on `veth-wan`. Make all changes in the live VM, then click **Evaluate Environment**.

# Requirements

1. **Enable IPv4 forwarding persistently**:
   - Create `/etc/sysctl.d/99-router.conf` with `net.ipv4.ip_forward = 1`.
   - Apply it live (`sysctl -p /etc/sysctl.d/99-router.conf`) so `/proc/sys/net/ipv4/ip_forward` is `1`.
2. **Add the missing default route in `lan`**:
   - Configure `lan` to route default traffic via its router gateway `10.72.1.1` (`ip -n lan route replace default via 10.72.1.1`).
3. **Configure persistent `nftables` `MASQUERADE` NAT on `veth-wan`**:
   - Author `/etc/nftables.conf` with a `postrouting` NAT chain (`type nat hook postrouting priority 100; policy accept;`) that applies `oifname "veth-wan" masquerade`.
   - Load `/etc/nftables.conf` live (`nft -f /etc/nftables.conf`) and enable `nftables.service` (`systemctl enable nftables`).
4. **Verify end-to-end routed + NATted traffic**:
   - `ip netns exec lan curl http://10.72.2.2:8080/whoami` must return `client_ip=10.72.2.1`.

# Verification Checklist

Before evaluating, verify routing, forwarding, NAT, and end-to-end traffic:

- `cat /proc/sys/net/ipv4/ip_forward && cat /etc/sysctl.d/99-router.conf`
- `ip -n lan route`
- `nft list ruleset`
- `ip netns exec lan curl -fsS http://10.72.2.2:8080/whoami`
