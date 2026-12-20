# Problem Statement

Archive volume **`/dev/vdc`** (`ext4`) fails to mount at **`/mnt/archive`**: the filesystem is flagged with errors, the mountpoint is missing, and **`/etc/fstab`** has a broken entry (wrong UUID and invalid options). Repair the filesystem without reformatting, fix `/etc/fstab`, and mount **`/mnt/archive`**.

# Requirements

- Repair the unmounted **`ext4`** filesystem on **`/dev/vdc`** **without reformatting** until its filesystem state reports **`clean`**.
- Create directory **`/mnt/archive`** and fix the single **`/etc/fstab`** entry for `/mnt/archive`:
  - Reference `/dev/vdc` by its real **`UUID=`** or **`LABEL=archive`** with type **`ext4`**.
  - Include valid mount option **`noatime`** and remove invalid options (`noatme`, `invalidopt`).
  - Pass `/etc/fstab` verification and `mount -a` cleanly.
- Mount **`/dev/vdc`** read-write at **`/mnt/archive`** (`ext4`, `noatime`) with existing **`/mnt/archive/manifest.json`** and **`/mnt/archive/records/batch-01.txt`** intact.
