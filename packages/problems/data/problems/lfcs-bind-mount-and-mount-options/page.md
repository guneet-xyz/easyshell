# Problem Statement

An internal publishing pipeline writes static artifacts into `/srv/storage/exports`, while a web server serves them from `/var/www/public` and must **never** be able to modify them—even if compromised.

Provision the attached 256 MiB disk `/dev/vdc` as an `ext4` volume mounted at `/srv/storage` (`noatime,nodev`), create `/srv/storage/exports`, and expose it at `/var/www/public` via a persistent **read-only bind mount** in `/etc/fstab`. Make all changes inside the live VM, then click **Evaluate Environment** to grade your work.

# Requirements

1. **Format `/dev/vdc` as `ext4` and mount at `/srv/storage` with `noatime,nodev`**:
   - Format `/dev/vdc` with `mkfs.ext4 /dev/vdc`.
   - Create `/srv/storage` and mount `/dev/vdc` there read-write with options `noatime` and `nodev`.
2. **Create `/srv/storage/exports` and mount read-only at `/var/www/public`**:
   - Create `/srv/storage/exports` inside the mounted storage volume and `/var/www/public` as the target mountpoint.
   - Bind-mount `/srv/storage/exports` onto `/var/www/public` **read-only** (`bind,ro`).
3. **Persist both mounts cleanly in `/etc/fstab`**:
   - Add `/srv/storage` using `UUID=<uuid>` (`ext4`, options including `noatime,nodev`).
   - Add `/var/www/public` as a persistent bind mount (`/srv/storage/exports /var/www/public none bind,ro 0 0`).
   - Confirm `findmnt --verify --tab-file /etc/fstab` and `mount -a` succeed cleanly.
4. **Verify read-only isolation and live propagation**:
   - Writing to `/var/www/public` must fail with `Read-only file system` (`EROFS`).
   - Writing to `/srv/storage/exports` must succeed and immediately appear under `/var/www/public`.

# Verification Checklist

Before evaluating, inspect both mounts and test write isolation:

- `findmnt -o TARGET,SOURCE,FSTYPE,OPTIONS /srv/storage /var/www/public`
- `findmnt --verify --tab-file /etc/fstab`
- `touch /var/www/public/should-fail` (must fail with Read-only file system)
- `touch /srv/storage/exports/probe && ls -l /var/www/public/probe && rm /srv/storage/exports/probe`
