# Problem Statement

After an unclean shutdown and a botched maintenance edit, the archive storage volume on `/dev/vdc` no longer mounts at `/mnt/archive`:

- `/etc/fstab` has a broken entry for `/mnt/archive` (wrong UUID and invalid mount options).
- The `/mnt/archive` mountpoint directory is missing.
- The `ext4` filesystem on `/dev/vdc` is flagged with filesystem errors (`clean with errors`) and requires offline repair with `e2fsck` **without reformatting** so existing archive data (`/mnt/archive/manifest.json`) is preserved.

Diagnose every issue, repair the filesystem and `/etc/fstab`, and mount `/mnt/archive` cleanly. Make all changes inside the live VM, then click **Evaluate Environment** to grade your work.

# Requirements

1. **Repair the `ext4` filesystem on `/dev/vdc` without reformatting**:
   - Inspect `/dev/vdc` with `dumpe2fs -h /dev/vdc` (or `tune2fs -l /dev/vdc`) and repair it while unmounted using `e2fsck -fy /dev/vdc` until `Filesystem state:` reports `clean`.
2. **Repair `/etc/fstab` and create `/mnt/archive`**:
   - Create the mountpoint directory `/mnt/archive`.
   - Fix the `/mnt/archive` entry in `/etc/fstab` to use `/dev/vdc`'s real `UUID=` (or `LABEL=archive`), filesystem type `ext4`, and valid mount options including `noatime` (removing typos/invalid options such as `noatme` and `invalidopt`).
   - Confirm `findmnt --verify --tab-file /etc/fstab` and `mount -a` succeed cleanly.
3. **Mount `/dev/vdc` at `/mnt/archive` read-write**:
   - Ensure `/dev/vdc` is mounted at `/mnt/archive` with `ext4` and `noatime`.
4. **Preserve the existing archive payload**:
   - Verify `/mnt/archive/manifest.json` and `/mnt/archive/records/batch-01.txt` remain intact.

# Verification Checklist

Before evaluating, verify the repaired volume:

- `dumpe2fs -h /dev/vdc | grep -i 'Filesystem state'`
- `blkid /dev/vdc`
- `findmnt --verify --tab-file /etc/fstab`
- `findmnt /mnt/archive`
- `cat /mnt/archive/manifest.json`
