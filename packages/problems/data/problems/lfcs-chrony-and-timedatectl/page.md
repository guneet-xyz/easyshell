# Problem Statement

This server currently has its system timezone set to **`America/New_York`**, and `chrony` is disabled with an unconfigured `/etc/chrony/chrony.conf`.

Standardize the server timezone to **`UTC`** using `timedatectl`, configure **Chrony** as an NTP client and local fallback reference clock for the internal `10.0.0.0/8` network, enable and start `chrony.service`, and verify `chronyc tracking`. Make all changes in the live VM, then click **Evaluate Environment**.

# Requirements

1. **Switch the system timezone to `UTC`**:
   - Run `timedatectl set-timezone UTC` so `timedatectl show -p Timezone --value` reports `UTC`.
2. **Configure `/etc/chrony/chrony.conf`**:
   - Include `pool 0.pool.ntp.org iburst`.
   - Include `local stratum 10` (so Chrony can serve local reference time even when isolated).
   - Include `allow 10.0.0.0/8` (allowing NTP queries from the private network).
   - Validate configuration syntax with `chronyd -p`.
3. **Enable and start `chrony.service`**:
   - Run `systemctl enable --now chrony` so `chrony.service` is both `active` and `enabled`.
4. **Verify live daemon communication**:
   - Confirm `chronyc tracking` responds cleanly with `Reference ID` and `Stratum`.

# Verification Checklist

Before evaluating, check your timezone and Chrony status:

- `timedatectl`
- `chronyd -p`
- `systemctl is-active chrony && systemctl is-enabled chrony`
- `chronyc tracking`
