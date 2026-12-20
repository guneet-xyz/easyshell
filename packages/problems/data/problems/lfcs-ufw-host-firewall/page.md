# Problem Statement

Peer network namespace **`client`** (`10.70.0.2/24`) reaches this VM over `veth0` (`10.70.0.1/24`), where local services listen on **`2222/tcp`**, **`8443/tcp`**, and **`9090/tcp`**. Configure and enable **UFW** with a deny-by-default ingress policy that allows `2222/tcp` and `8443/tcp` from `10.70.0.0/24` and blocks `9090/tcp`.

# Requirements

- Set UFW default policies to **deny incoming** and **allow outgoing**.
- Allow **`2222/tcp`** and **`8443/tcp`** from **`10.70.0.0/24`**.
- Add an explicit **deny** rule for **`9090/tcp`** while keeping the local service on port `9090` running.
- Activate **UFW** live and enable **`ufw.service`** for boot persistence.
- From namespace `client`, `10.70.0.1:2222` (`ADMIN-OK`) and `10.70.0.1:8443` (`HTTPS-OK`) must succeed while `10.70.0.1:9090` is blocked.
