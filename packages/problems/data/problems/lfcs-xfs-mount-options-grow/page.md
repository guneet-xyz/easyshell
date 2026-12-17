# Problem Statement

Your team needs a dedicated, security-hardened `XFS` log volume on the attached 512 MiB disk `/dev/vdc`. Initially the volume is sized at `320 MiB` (modern `mkfs.xfs` requires > 300 MB), and before handing it off to production you must expand both the partition and the live mounted `XFS` filesystem online to claim the rest of the disk.

Make all changes inside the live VM, then click **Evaluate Environment** to grade your work.

# Requirements

1. **Create an initial 320 MiB GPT partition and format as `XFS`**:
   - Create a GPT partition table on `/dev/vdc` with partition `/dev/vdc1` initially sized at `320 MiB`.
   - Format `/dev/vdc1` as `xfs` with filesystem label `logs` (`mkfs.xfs -L logs /dev/vdc1`).
2. **Mount persistently with hardened mount options**:
   - Create `/mnt/logs`.
   - Add a persistent `/etc/fstab` entry for `/mnt/logs` (using `UUID=` or `LABEL=logs`) with filesystem type `xfs` and mount options including `noexec`, `nodev`, and `nosuid`.
   - Mount `/mnt/logs` via `mount -a`.
3. **Grow the partition and expand `XFS` online**:
   - Grow `/dev/vdc1` to fill `/dev/vdc` (using `growpart /dev/vdc 1` or `parted -s /dev/vdc resizepart 1 100%`).
   - Expand the mounted `XFS` filesystem online with `xfs_growfs /mnt/logs` so the live filesystem reports at least `420 MiB` total size.

# Verification Checklist

Before evaluating, check your filesystem and mount options:

- `blkid /dev/vdc1`
- `findmnt -o TARGET,SOURCE,FSTYPE,OPTIONS /mnt/logs`
- `lsblk /dev/vdc`
- `df -h /mnt/logs`
- `xfs_info /mnt/logs`
