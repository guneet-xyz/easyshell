# Problem Statement

An LVM logical volume `vg_db/lv_pg` (formatted `ext4`) is mounted at `/var/lib/pgdata` and holds a live database directory (`PG_VERSION`, `postgresql.conf`, `WAL_MARKER`, `base/ledger.csv`, and `base/accounts.json`).

To capture a point-in-time backup without stopping the database or copying a live changing tree directly, create a `64 MiB` LVM snapshot named `lv_pg_snap`, mount the snapshot read-only, archive its contents to `/var/backups/pgdata-snap.tar.gz`, and then cleanly unmount and remove the snapshot so it does not fill up and invalidate. Make all changes inside the live VM, then click **Evaluate Environment** to grade your work.

# Requirements

1. **Create a `64 MiB` LVM snapshot `lv_pg_snap` of `vg_db/lv_pg`**:
   - Run `lvcreate -s -L 64M -n lv_pg_snap /dev/vg_db/lv_pg` (LVM automatically records the snapshot metadata transaction in `/etc/lvm/archive/`).
2. **Mount the snapshot read-only and archive its contents**:
   - Mount `/dev/vg_db/lv_pg_snap` read-only (`-o ro`, e.g. at `/mnt/pgdata-snap`).
   - Create a gzip-compressed tar archive at `/var/backups/pgdata-snap.tar.gz` containing all dataset files from the snapshot root (e.g. `tar -czf /var/backups/pgdata-snap.tar.gz -C /mnt/pgdata-snap .`).
   - Every dataset file in the archive must match the exact SHA-256 checksum of `/var/lib/pgdata`.
3. **Cleanly unmount and remove the snapshot**:
   - Unmount the snapshot mountpoint (`umount /mnt/pgdata-snap`).
   - Remove `vg_db/lv_pg_snap` (`lvremove -f /dev/vg_db/lv_pg_snap`) so zero stale snapshots remain active.
4. **Keep `/var/lib/pgdata` mounted and intact**:
   - Do not modify or delete any files under `/var/lib/pgdata`.

# Verification Checklist

Before evaluating, verify your backup archive and clean LVM state:

- `lvs vg_db` (only `lv_pg` should remain)
- `ls -l /etc/lvm/archive/vg_db_*.vg`
- `tar -tzf /var/backups/pgdata-snap.tar.gz`
- `findmnt /var/lib/pgdata`
