# Problem Statement

Two blank 256 MiB virtio disks (**`/dev/vdc`** and **`/dev/vdd`**) are attached to this VM. Pool both disks with LVM to provision a `300 MiB` `ext4` volume mounted persistently at **`/srv/app-data`**.

# Requirements

- Initialize **`/dev/vdc`** and **`/dev/vdd`** as LVM Physical Volumes and combine both into Volume Group **`vg_data`**.
- Create Logical Volume **`lv_app`** inside **`vg_data`** sized at least **`300 MiB`**.
- Format **`/dev/vg_data/lv_app`** as **`ext4`** and mount it read-write at **`/srv/app-data`**.
- Add a valid persistent **`/etc/fstab`** entry for **`/srv/app-data`** (`ext4`) referencing `/dev/vg_data/lv_app`, `/dev/mapper/vg_data-lv_app`, or its `UUID=` (passing `mount -a`).
