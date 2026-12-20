# Problem Statement

Provision a hardened **`XFS`** log volume on the attached 512 MiB disk **`/dev/vdc`** mounted persistently at **`/mnt/logs`**, starting at `320 MiB` and then expanding both the partition and live `XFS` filesystem online to fill the disk.

# Requirements

- Create a GPT partition table on **`/dev/vdc`** with partition **`/dev/vdc1`** initially sized at `320 MiB` and formatted **`xfs`** with filesystem label **`logs`**.
- Create **`/mnt/logs`**, add a valid persistent **`/etc/fstab`** entry (`xfs`) using **`UUID=`** or **`LABEL=logs`** with mount options including **`noexec`**, **`nodev`**, and **`nosuid`**, and mount **`/mnt/logs`** with those options enforced.
- Grow **`/dev/vdc1`** to fill `/dev/vdc` and expand the mounted `xfs` filesystem online so both the partition and live writable filesystem are at least **`420 MiB`**.
