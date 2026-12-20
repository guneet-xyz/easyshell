# Problem Statement

This VM routes between two isolated network namespaces: **`lan`** (`10.72.1.2/24` ↔ host `veth-lan` `10.72.1.1/24`) and **`wan`** (`10.72.2.2/24` ↔ host `veth-wan` `10.72.2.1/24`). An HTTP server in `wan` at **`10.72.2.2:8080/whoami`** returns `client_ip=<ip>` and has no route back to `10.72.1.0/24`. Enable IPv4 forwarding, routing, and source NAT (`MASQUERADE`).

# Requirements

- Persist **`net.ipv4.ip_forward = 1`** in **`/etc/sysctl.d/99-router.conf`** and activate it live (`/proc/sys/net/ipv4/ip_forward` = `1`).
- Add a default route via **`10.72.1.1`** inside the **`lan`** network namespace.
- Author a valid **`/etc/nftables.conf`** with a `postrouting` NAT chain (`type nat hook postrouting`) applying **`masquerade`** on outbound interface **`veth-wan`**, load it live, and enable **`nftables.service`**.
- Requests from `lan` to **`http://10.72.2.2:8080/whoami`** must succeed and return **`client_ip=10.72.2.1`**.
