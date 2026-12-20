# Problem Statement

This VM currently uses timezone **`America/New_York`** and has **`chrony`** disabled with an unconfigured **`/etc/chrony/chrony.conf`**. Standardize the timezone to **`UTC`**, configure Chrony as an NTP client and local fallback server for `10.0.0.0/8`, and activate the service.

# Requirements

- Set the system timezone to **`UTC`**.
- Configure valid **`/etc/chrony/chrony.conf`** (passing configuration validation) containing:
  - `pool 0.pool.ntp.org iburst`
  - `local stratum 10`
  - `allow 10.0.0.0/8`
- Ensure **`chrony.service`** is both **`active`** and **`enabled`**, and `chronyc tracking` responds cleanly with `Reference ID` and `Stratum`.
