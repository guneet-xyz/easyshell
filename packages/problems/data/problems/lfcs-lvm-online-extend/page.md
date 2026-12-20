# Problem Statement

LVM volume **`vg_store/lv_media`** (`128 MiB`, `ext4` on `/dev/vdc`) is mounted persistently at **`/srv/media`** and holds critical sentinel file **`/srv/media/keep.txt`**. Use the newly attached 256 MiB disk **`/dev/vdd`** to expand the volume and filesystem online without data loss.

# Requirements

- Add **`/dev/vdd`** as a Physical Volume into Volume Group **`vg_store`** (alongside `/dev/vdc`).
- Extend Logical Volume **`vg_store/lv_media`** to at least **`300 MiB`**.
- Resize the mounted **`ext4`** filesystem at **`/srv/media`** online so reported capacity is at least **`280 MiB`** and the volume remains writable.
- Preserve **`/srv/media/keep.txt`** intact and keep **`/srv/media`** mounted persistently in **`/etc/fstab`** (do **not** reformat).
