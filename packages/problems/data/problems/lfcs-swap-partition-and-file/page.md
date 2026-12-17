# Problem Statement

This VM currently has zero swap configured and uses the default kernel swappiness. Configure a tiered swap setup backed by both a dedicated swap partition on `/dev/vdc` (higher priority) and a root-filesystem swapfile (fallback priority), persist both in `/etc/fstab`, and tune `vm.swappiness` to `20`.

Make all changes inside the live VM, then click **Evaluate Environment** to grade your work.

# Requirements

1. **Create and activate a `128 MiB` swap partition on `/dev/vdc1` with priority `10`**:
   - Create a GPT partition `/dev/vdc1` of size `128 MiB` on `/dev/vdc`.
   - Format `/dev/vdc1` with `mkswap /dev/vdc1`.
   - Activate `/dev/vdc1` as swap with priority `10`.
2. **Create and activate a `64 MiB` swapfile at `/swapfile` with priority `5`**:
   - Allocate a non-sparse `64 MiB` file at `/swapfile` (e.g. `dd if=/dev/zero of=/swapfile bs=1M count=64`).
   - Set permissions strictly to `0600`.
   - Format with `mkswap /swapfile` and activate with priority `5`.
3. **Persist both swap areas in `/etc/fstab`**:
   - Add an `/etc/fstab` entry for `/dev/vdc1` (via `UUID=<uuid>` or `/dev/vdc1`) with type `swap`, options including `pri=10` (e.g. `sw,pri=10`), and dump/pass `0 0`.
   - Add an `/etc/fstab` entry for `/swapfile` with type `swap`, options including `pri=5` (e.g. `sw,pri=5`), and dump/pass `0 0`.
4. **Configure `vm.swappiness = 20` persistently and live**:
   - Create `/etc/sysctl.d/99-swap.conf` containing `vm.swappiness = 20`.
   - Apply the setting immediately so `/proc/sys/vm/swappiness` reads `20`.

# Verification Checklist

Before evaluating, verify active swap and sysctl settings:

- `swapon --show`
- `cat /proc/swaps`
- `stat -c '%a %s' /swapfile`
- `cat /proc/sys/vm/swappiness`
- `cat /etc/sysctl.d/99-swap.conf`
