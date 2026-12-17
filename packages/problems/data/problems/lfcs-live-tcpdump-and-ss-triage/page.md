# Problem Statement

A monitoring client running inside the isolated peer namespace `probe` (`10.74.0.2/24`) sends periodic HTTP health checks every second to **`http://10.74.0.1:8888/health`** over host interface **`veth-mon`** (`10.74.0.1/24`), but every check is failing.

There are **two distinct faults** preventing communication—one at the firewall layer and one at the service socket layer. Use `tcpdump`, `ss`, and `nft` to diagnose both issues live, repair them, and save a live packet capture proving bidirectional traffic is restored. Make all changes in the live VM, then click **Evaluate Environment**.

# Requirements

1. **Diagnose live traffic and sockets**:
   - Inspect live incoming probes with `tcpdump -ni veth-mon tcp port 8888`.
   - Inspect listening sockets (`ss -tlnp`) and active firewall rules (`nft list ruleset`).
2. **Remove the blocking firewall rule**:
   - Delete or flush the `nftables` rule dropping TCP port `8888` on `veth-mon` (e.g. `nft delete table inet triage`).
3. **Fix the service bind address**:
   - Update `/etc/telemetry-api.conf` so `BIND_HOST=0.0.0.0` (or `10.74.0.1`) instead of `127.0.0.1`.
   - Restart `telemetry-api.service` (`systemctl restart telemetry-api.service`) and confirm `ss -tln` shows `0.0.0.0:8888`.
4. **Capture verified live traffic to `/var/tmp/fixed.pcap`**:
   - Capture live working port-`8888` traffic on `veth-mon` (including both requests from `10.74.0.2` and replies from `10.74.0.1:8888`) into `/var/tmp/fixed.pcap`:
     `tcpdump -ni veth-mon -c 6 -w /var/tmp/fixed.pcap tcp port 8888`

# Verification Checklist

Before evaluating, confirm both fixes and your packet capture:

- `ss -tlnp | grep 8888`
- `nft list ruleset`
- `ip netns exec probe curl -fsS http://10.74.0.1:8888/health`
- `tcpdump -nn -r /var/tmp/fixed.pcap`
