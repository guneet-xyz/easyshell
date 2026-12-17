# Problem Statement

This VM already has an active LVM volume `vg_store/lv_media` (`128 MiB`, formatted `ext4` on `/dev/vdc`) mounted persistently at `/srv/media`, storing a critical sentinel file `/srv/media/keep.txt`.

A brand-new 256 MiB disk (`/dev/vdd`) has been attached to relieve capacity pressure. Expand `vg_store` using `/dev/vdd` and grow both `lv_media` and its `ext4` filesystem **online** (while keeping `/srv/media` mounted and `/srv/media/keep.txt` intact). Make all changes inside the live VM, then click **Evaluate Environment** to grade your work.

# Requirements

1. **Add `/dev/vdd` to Volume Group `vg_store`**:
   - Initialize `/dev/vdd` as a Physical Volume (`pvcreate /dev/vdd`).
   - Extend `vg_store` with `/dev/vdd` (`vgextend vg_store /dev/vdd`).
2. **Extend Logical Volume `lv_media` online**:
   - Grow `/dev/vg_store/lv_media` to at least `300 MiB` (e.g., `lvextend -r -L +200M /dev/vg_store/lv_media`).
3. **Resize the live `ext4` filesystem**:
   - Expand the `ext4` filesystem (via `lvextend -r` or `resize2fs /dev/vg_store/lv_media`) so `df` reports the expanded capacity (`>= 280 MiB`).
4. **Preserve existing data and persistent mount**:
   - Do not reformat the volume or delete `/srv/media/keep.txt`.
   - Keep `/srv/media` mounted read-write and persisted in `/etc/fstab`.

# Verification Checklist

Before evaluating, verify the expanded volume and intact data:

- `pvs && vgs && lvs`
- `df -h /srv/media`
- `findmnt /srv/media`
- `cat /srv/media/keep.txt`
