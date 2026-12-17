# Problem Statement

This VM is currently running with untuned kernel defaults (`net.core.somaxconn=512`, `vm.swappiness=60`, `fs.file-max=524288`, `net.ipv4.tcp_syncookies=0`).

Persist four production kernel tuning parameters in **`/etc/sysctl.d/99-production.conf`** and apply them immediately to the live kernel without rebooting. Make all changes in the live VM, then click **Evaluate Environment**.

# Requirements

1. **Author `/etc/sysctl.d/99-production.conf`** containing:
   - `net.core.somaxconn = 4096`
   - `vm.swappiness = 10`
   - `fs.file-max = 2097152`
   - `net.ipv4.tcp_syncookies = 1`
2. **Apply all four parameters live**:
   - Load the drop-in file via `sysctl -p /etc/sysctl.d/99-production.conf` (or `sysctl --system`).
   - Confirm `/proc/sys/net/core/somaxconn`, `/proc/sys/vm/swappiness`, `/proc/sys/fs/file-max`, and `/proc/sys/net/ipv4/tcp_syncookies` match the target values.

# Verification Checklist

Before evaluating, verify both the persisted drop-in and live `/proc/sys` values:

- `cat /etc/sysctl.d/99-production.conf`
- `sysctl net.core.somaxconn vm.swappiness fs.file-max net.ipv4.tcp_syncookies`
