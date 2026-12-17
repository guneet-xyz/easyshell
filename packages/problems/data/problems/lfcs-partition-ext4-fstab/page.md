# Problem Statement

A new 256 MiB raw virtio block device (`/dev/vdc`) has been attached to this Linux VM for application data storage.

Partition the disk with GPT, format the new partition as `ext4` with label `appdata`, and configure a persistent mount at `/mnt/appdata` in `/etc/fstab` using a stable identifier (`UUID=` or `LABEL=`). Make all changes inside the live VM, then click **Evaluate Environment** to grade your work.

# Requirements

1. **Create a GPT partition on `/dev/vdc`**:
   - Initialize `/dev/vdc` with a **GPT** partition table (`gpt`).
   - Create primary partition `/dev/vdc1` with a size of approximately `200 MiB` (at least `180 MiB`).
2. **Format `/dev/vdc1` as `ext4` with label `appdata`**:
   - Format `/dev/vdc1` using `mkfs.ext4` and assign the filesystem label `appdata`.
3. **Configure a persistent mount in `/etc/fstab`**:
   - Create the mountpoint directory `/mnt/appdata`.
   - Add a valid `/etc/fstab` entry for `/mnt/appdata` with filesystem type `ext4` using `UUID=<uuid>` or `LABEL=appdata` (do not use raw `/dev/vdc1`).
   - Ensure `mount -a` succeeds cleanly without errors.
4. **Mount and verify read-write access**:
   - Mount `/dev/vdc1` at `/mnt/appdata` read-write and verify files can be written to it.

# Verification Checklist

Before evaluating, inspect your storage stack:

- `lsblk -f /dev/vdc`
- `blkid /dev/vdc /dev/vdc1`
- `findmnt /mnt/appdata`
- `findmnt --verify --tab-file /etc/fstab && mount -a`
