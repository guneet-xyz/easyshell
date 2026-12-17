# Problem Statement

This VM is connected to an isolated peer network namespace `client` (`10.71.0.2/24`) over host interface `veth0` (`10.71.0.1/24`). Two TCP daemons are listening on `0.0.0.0`:

- **`8080/tcp`** — Public HTTP service (`PUBLIC-8080-OK`)
- **`5432/tcp`** — Internal database service (`DB-5432-SECRET`)

Author a persistent **nftables** ruleset in `/etc/nftables.conf` using `table inet filter`, load it into the live kernel, and enable `nftables.service` so the policy survives reboots. Make all changes in the live VM, then click **Evaluate Environment**.

# Requirements

1. **Author `/etc/nftables.conf`**:
   - Start with `flush ruleset` so reloading is atomic and idempotent.
   - Define `table inet filter` with an `input` chain (`type filter hook input priority 0; policy drop;`).
   - Allow loopback traffic (`iif "lo" accept` or `iifname "lo" accept`).
   - Allow stateful return traffic (`ct state established,related accept`).
   - Allow incoming TCP port `8080` (`tcp dport 8080 accept`).
   - Block incoming TCP port `5432` from external peers (via explicit `tcp dport 5432 drop` and/or default `policy drop`) while keeping `5432` reachable locally over `127.0.0.1`.
2. **Validate and load the ruleset live**:
   - Check syntax with `nft -c -f /etc/nftables.conf`.
   - Load it into the running kernel (`nft -f /etc/nftables.conf` or `systemctl restart nftables`).
3. **Persist across reboots**:
   - Enable `nftables.service` (`systemctl enable nftables`).

# Verification Checklist

Before evaluating, confirm both syntax/persistence and live peer filtering:

- `nft -c -f /etc/nftables.conf`
- `nft list ruleset`
- `systemctl is-enabled nftables`
- `ip netns exec client nc -w 2 10.71.0.1 8080` (expects `PUBLIC-8080-OK`)
- `nc -w 2 127.0.0.1 5432` (expects `DB-5432-SECRET`)
- `ip netns exec client nc -w 2 10.71.0.1 5432` (expects timeout / dropped)
