# Problem Statement

This VM is running with untuned kernel defaults (`net.core.somaxconn`, `vm.swappiness`, `fs.file-max`, and `net.ipv4.tcp_syncookies`). Persist four production kernel parameters in **`/etc/sysctl.d/99-production.conf`** and apply them live without rebooting.

# Requirements

- Create **`/etc/sysctl.d/99-production.conf`** setting all four parameters:
  - `net.core.somaxconn = 4096`
  - `vm.swappiness = 10`
  - `fs.file-max = 2097152`
  - `net.ipv4.tcp_syncookies = 1`
- Apply all four parameters immediately so the corresponding live values under **`/proc/sys/`** match the target values.
