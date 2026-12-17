# Problem Statement

This VM is connected to an isolated peer network namespace named `client` (`10.70.0.2/24`) over the host interface `veth0` (`10.70.0.1/24`). Three local TCP services are listening on `0.0.0.0`:

- **`2222/tcp`** — Admin service (`ADMIN-OK`)
- **`8443/tcp`** — HTTPS edge service (`HTTPS-OK`)
- **`9090/tcp`** — Internal metrics service (`INTERNAL-9090`)

Currently UFW is disabled, leaving port `9090` exposed to `client`. Configure and enable **UFW** to enforce a deny-by-default host firewall policy while keeping `2222/tcp` and `8443/tcp` reachable from the `10.70.0.0/24` subnet. Make all changes in the live VM, then click **Evaluate Environment**.

# Requirements

1. **Set default UFW policies**:
   - Deny all incoming traffic by default (`ufw default deny incoming`).
   - Allow outgoing traffic by default (`ufw default allow outgoing`).
2. **Allow authorized subnet access**:
   - Allow TCP port `2222` from `10.70.0.0/24`.
   - Allow TCP port `8443` from `10.70.0.0/24`.
3. **Explicitly deny internal port**:
   - Add an explicit deny rule for `9090/tcp` (`ufw deny 9090/tcp`).
   - Keep the local service on port `9090` running (block it via firewall, do not kill the daemon).
4. **Enable UFW live and at boot**:
   - Enable UFW (`ufw --force enable`) and ensure `ufw.service` is enabled (`systemctl enable ufw`).

# Verification Checklist

Before evaluating, test your firewall live from the peer `client` namespace:

- `ufw status verbose`
- `systemctl is-enabled ufw`
- `ip netns exec client nc -w 2 10.70.0.1 2222` (expects `ADMIN-OK`)
- `ip netns exec client nc -w 2 10.70.0.1 8443` (expects `HTTPS-OK`)
- `ip netns exec client nc -w 2 10.70.0.1 9090` (expects timeout / blocked)
