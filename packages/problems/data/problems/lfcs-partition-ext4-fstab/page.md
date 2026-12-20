# Problem Statement

A raw 256 MiB virtio block device (**`/dev/vdc`**) is attached to this VM for application storage. Partition it with GPT, format it as `ext4`, and configure a persistent read-write mount at **`/mnt/appdata`**.

# Requirements

- Initialize **`/dev/vdc`** with a **GPT** partition table and create primary partition **`/dev/vdc1`** sized ~200 MiB (at least **`180 MiB`**).
- Format **`/dev/vdc1`** as **`ext4`** with filesystem label **`appdata`**.
- Create mountpoint **`/mnt/appdata`** and add a valid persistent **`/etc/fstab`** entry (`ext4`) referencing **`UUID=<uuid>`** or **`LABEL=appdata`** (do **not** use raw `/dev/vdc1`).
- Mount **`/dev/vdc1`** read-write at **`/mnt/appdata`** with `/etc/fstab` passing validation cleanly.
