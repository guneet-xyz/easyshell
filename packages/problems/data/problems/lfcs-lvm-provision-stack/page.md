# Problem Statement

Two blank 256 MiB virtio disks (`/dev/vdc` and `/dev/vdd`) have been attached to this Linux VM. Because the application requires a `300 MiB` volume—larger than any single disk—you must pool both disks with LVM, format the resulting logical volume as `ext4`, and mount it persistently at `/srv/app-data`.

Make all changes inside the live VM, then click **Evaluate Environment** to grade your work.

# Requirements

1. **Initialize Physical Volumes and create Volume Group `vg_data`**:
   - Initialize both `/dev/vdc` and `/dev/vdd` as LVM Physical Volumes (`pvcreate`).
   - Create Volume Group `vg_data` spanning both `/dev/vdc` and `/dev/vdd` (`vgcreate`).
2. **Create Logical Volume `lv_app`**:
   - Create Logical Volume `lv_app` in `vg_data` with a size of at least `300 MiB` (`lvcreate -L 300M -n lv_app vg_data`).
3. **Format as `ext4` and mount at `/srv/app-data`**:
   - Format `/dev/vg_data/lv_app` with `mkfs.ext4`.
   - Create `/srv/app-data` and mount the logical volume there read-write.
4. **Persist the mount in `/etc/fstab`**:
   - Add a valid `/etc/fstab` entry for `/srv/app-data` (`ext4`) referencing `/dev/vg_data/lv_app`, `/dev/mapper/vg_data-lv_app`, or its `UUID=`.
   - Ensure `mount -a` succeeds cleanly.

# Verification Checklist

Before evaluating, inspect your LVM stack and mount:

- `pvs && vgs && lvs`
- `blkid /dev/vg_data/lv_app`
- `findmnt /srv/app-data`
- `findmnt --verify --tab-file /etc/fstab && mount -a`
