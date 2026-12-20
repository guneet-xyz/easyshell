# Problem Statement

Configure tiered swap on this VM using a higher-priority swap partition on **`/dev/vdc`** and a fallback root swapfile at **`/swapfile`**, persist both in **`/etc/fstab`**, and tune **`vm.swappiness`** to **`20`**.

# Requirements

- Create a **`128 MiB`** GPT partition **`/dev/vdc1`** on `/dev/vdc`, format it as swap, and activate it with priority **`10`**.
- Create a non-sparse **`64 MiB`** swapfile at **`/swapfile`** with mode **`0600`**, format it as swap, and activate it with priority **`5`**.
- Persist both in **`/etc/fstab`** (type `swap`, dump/pass `0 0`):
  - `/dev/vdc1` (via `UUID=` or `/dev/vdc1`) with option **`pri=10`**
  - `/swapfile` with option **`pri=5`**
- Set **`vm.swappiness = 20`** persistently in **`/etc/sysctl.d/99-swap.conf`** and apply it live so `/proc/sys/vm/swappiness` reads **`20`**.
