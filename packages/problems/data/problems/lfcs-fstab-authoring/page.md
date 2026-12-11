# Problem Statement

A bad edit left `/etc/fstab` with a malformed entry (missing dump/pass fields and a typo in its mount options), and three new persistent filesystems still need to be configured before the next maintenance reboot. A backup of the original file has been saved at `/etc/fstab.orig` — do not remove it.

Because this container runs unprivileged without physical block devices, you will author `/etc/fstab`, create the mountpoint directories, and validate syntax using `findmnt --verify --tab-file /etc/fstab` (do **not** run `mount -a`).

Complete all steps directly inside the live container, then click **Evaluate Environment** to grade your work.

# Requirements

1. **Fix the broken `/srv/archive` entry in `/etc/fstab`**:
   - Repair the malformed entry (`UUID=99999999-8888-7777-6666-555555555555`) by correcting `noatme` to `noatime` and adding the missing 5th and 6th fields (`0` and `2`):
     - Source: `UUID=99999999-8888-7777-6666-555555555555`
     - Mountpoint: `/srv/archive`
     - Type: `ext4`
     - Options: `defaults,noatime`
     - Dump / Pass: `0` `2`
2. **Add 3 persistent mount entries to `/etc/fstab`**:
   - **Data volume**: `UUID=11111111-2222-3333-4444-555555555555` mounted at `/srv/data`, type `ext4`, options `defaults,noatime`, dump `0`, pass `2`
   - **Uploads volume**: `UUID=aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee` mounted at `/var/uploads`, type `xfs`, options `defaults,nodev,nosuid,noexec`, dump `0`, pass `2`
   - **Cache tmpfs**: `tmpfs` mounted at `/run/app-cache`, type `tmpfs`, options `size=128m,mode=0755,noexec,nosuid`, dump `0`, pass `0`
3. **Create all mountpoint directories**:
   - Ensure `/srv/archive`, `/srv/data`, `/var/uploads`, and `/run/app-cache` exist as directories.
   - Keep `/etc/fstab.orig` intact.
4. **Validate `/etc/fstab` syntax**:
   - Ensure every active line has all 6 fields and `findmnt --verify --tab-file /etc/fstab` reports `0 parse errors` and `0 warnings` (Note: `unreachable on boot required source: UUID=...` is expected inside a container because the synthetic UUID block devices are not attached).

# Verification Checklist

Before evaluating, you can verify your work interactively:

- `cat /etc/fstab`
- `findmnt --tab-file /etc/fstab`
- `findmnt --verify --tab-file /etc/fstab` (confirm `0 parse errors` and `0 warnings`)
- `ls -ld /srv/archive /srv/data /var/uploads /run/app-cache /etc/fstab.orig`
