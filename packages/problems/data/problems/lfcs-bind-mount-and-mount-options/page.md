# Problem Statement

Provision attached 256 MiB disk **`/dev/vdc`** as an **`ext4`** volume at **`/srv/storage`**, create **`/srv/storage/exports`**, and expose it at **`/var/www/public`** via a persistent **read-only bind mount** so web processes can read artifacts but never modify them.

# Requirements

- Format **`/dev/vdc`** as **`ext4`** and mount it read-write at **`/srv/storage`** with mount options **`noatime`** and **`nodev`**.
- Create **`/srv/storage/exports`** and **`/var/www/public`**, and bind-mount `/srv/storage/exports` onto **`/var/www/public`** **read-only** (`bind,ro`).
- Persist both mounts cleanly in **`/etc/fstab`** (passing validation and `mount -a`):
  - `/srv/storage` via **`UUID=<uuid>`** (`ext4`, options including `noatime,nodev`)
  - `/var/www/public` binding `/srv/storage/exports` with options including `bind,ro`
- Writes to **`/var/www/public`** must fail (`EROFS`), while writes to **`/srv/storage/exports`** succeed and appear immediately under `/var/www/public`.
