# Problem Statement

LVM volume **`vg_db/lv_pg`** (`ext4`) is mounted at **`/var/lib/pgdata`** holding live database files (`PG_VERSION`, `postgresql.conf`, `WAL_MARKER`, `base/ledger.csv`, `base/accounts.json`). Capture a point-in-time backup using a `64 MiB` LVM snapshot, archive it, and clean up the snapshot.

# Requirements

- Create a **`64 MiB`** LVM snapshot named **`lv_pg_snap`** of **`vg_db/lv_pg`**.
- Mount **`vg_db/lv_pg_snap`** read-only and create gzip-compressed tar archive **`/var/backups/pgdata-snap.tar.gz`** containing all 5 dataset files matching the exact SHA-256 checksums of `/var/lib/pgdata`.
- Unmount the snapshot and remove **`vg_db/lv_pg_snap`** so zero snapshots remain active.
- Keep **`/var/lib/pgdata`** mounted and unmodified.
