# Problem Statement

Peer namespace **`probe`** (`10.74.0.2/24`) sends periodic HTTP health checks to **`http://10.74.0.1:8888/health`** over host interface **`veth-mon`** (`10.74.0.1/24`), but every request fails due to both a firewall fault and a service bind fault. Remediate both and capture proof of restored bidirectional traffic.

# Requirements

- Remove the active **`nftables`** rule dropping or rejecting TCP port **`8888`** on **`veth-mon`**.
- Update **`/etc/telemetry-api.conf`** so **`BIND_HOST`** is **`0.0.0.0`** (or **`10.74.0.1`**) instead of `127.0.0.1`, and restart **`telemetry-api.service`** so it is `active` and listening on a reachable port-`8888` address.
- From namespace `probe`, **`GET http://10.74.0.1:8888/health`** must return healthy `telemetry-api` JSON.
- Save a valid packet capture at **`/var/tmp/fixed.pcap`** containing live bidirectional port-`8888` traffic on `veth-mon` (both requests from `10.74.0.2` and replies from `10.74.0.1:8888`).
