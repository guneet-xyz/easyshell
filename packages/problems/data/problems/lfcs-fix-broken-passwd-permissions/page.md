# Problem Statement

A botched recovery script corrupted account database permissions, broke **`/home/dana`**, and left orphaned files (deleted UID/GID `9999`) mixed with legitimate `root:root` and `dana:dana` files under **`/srv/data`**. Restore secure permissions and selectively reclaim unowned files.

# Requirements

- Restore ownership and permissions on account databases and home directory:
  - **`/etc/passwd`**: `root:root`, mode **`0644`**
  - **`/etc/shadow`**: `root:shadow`, mode **`0640`**
  - **`/etc/gshadow`**: `root:shadow`, mode **`0640`**
  - **`/home/dana`**: `dana:dana`, mode **`0750`**
- Reassign all unowned files (missing user or group) under **`/srv/data`** to **`dana:dana`**.
- Preserve existing legitimate ownership under **`/srv/data`**—keep **`/srv/data/README.md`** owned by **`root:root`** and existing `dana:dana` files intact.
