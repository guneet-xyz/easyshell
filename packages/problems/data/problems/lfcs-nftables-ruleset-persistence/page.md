# Problem Statement

Peer network namespace **`client`** (`10.71.0.2/24`) reaches this VM over `veth0` (`10.71.0.1/24`), where local TCP daemons listen on **`8080`** (`PUBLIC-8080-OK`) and **`5432`** (`DB-5432-SECRET`). Configure and persist an **nftables** ruleset blocking external access to `5432` while allowing `8080` and loopback.

# Requirements

- Author a valid **`/etc/nftables.conf`** (beginning with `flush ruleset`) defining **`table inet filter`** with an **`input`** chain (`type filter hook input priority 0; policy drop;`):
  - Accept loopback interface traffic (`lo`).
  - Accept stateful **`established,related`** connections.
  - Accept incoming **`tcp dport 8080`**.
  - Block external access to **`5432/tcp`** while keeping the local daemon running and reachable via `127.0.0.1:5432`.
- Load the ruleset into the live kernel and enable **`nftables.service`** for boot persistence.
- From `client`, `10.71.0.1:8080` must succeed and `10.71.0.1:5432` must be dropped; local `127.0.0.1:5432` must continue to respond.
