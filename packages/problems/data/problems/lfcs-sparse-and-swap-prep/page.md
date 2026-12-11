# Problem Statement

Linux administrators must know the critical difference between **fully allocated (non-sparse)** files — required for swapfiles because the kernel rejects swapfiles with holes — and **sparse** files, which are ideal for thin-provisioned VM disk images.

Your job is to prepare a persistent 64 MiB swapfile at `/srv/swap/app.swap` (without invoking `swapon`, which requires privileged host kernel capabilities) and create a 512 MiB sparse disk image at `/srv/images/disk.img`.

Complete all steps directly inside the live container, then click **Evaluate Environment** to grade your work.

# Requirements

1. **Create a non-sparse 64 MiB swapfile**:
   - Allocate `/srv/swap/app.swap` with an exact size of 64 MiB (`67108864` bytes) and real backing blocks using `dd if=/dev/zero ...` or `fallocate -l 64M ...` (do **not** use `truncate`, which creates holes).
2. **Secure permissions and format as Linux swap**:
   - Set permissions on `/srv/swap/app.swap` to `0600` (owned by `root:root`).
   - Initialize the swap signature with `mkswap /srv/swap/app.swap`.
3. **Register the swapfile in `/etc/fstab`**:
   - Add a valid 6-field persistent swap entry to `/etc/fstab`:
     ```
     /srv/swap/app.swap none swap sw 0 0
     ```
4. **Create a 512 MiB sparse disk image**:
   - Create `/srv/images/disk.img` with an apparent size of 512 MiB (`536870912` bytes) and `0` allocated 512-byte disk blocks (`stat -c '%b' /srv/images/disk.img` must output `0`).

# Verification Checklist

Before evaluating, you can verify your work interactively:

- `stat -c 'size=%s blocks=%b mode=%a owner=%U:%G' /srv/swap/app.swap`
- `blkid /srv/swap/app.swap` (should report `TYPE="swap"`)
- `grep '/srv/swap/app.swap' /etc/fstab`
- `stat -c 'size=%s blocks=%b' /srv/images/disk.img` (should show `size=536870912 blocks=0`)
- `ls -lh /srv/images/disk.img && du -h /srv/images/disk.img`
