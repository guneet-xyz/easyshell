# Problem Statement

An emergency security scan detected severe account database, home directory, and filesystem ownership defects on this server after a botched recovery script ran as root:

- Critical account database files (`/etc/passwd`, `/etc/shadow`, and `/etc/gshadow`) have dangerous permissions and/or incorrect group ownership.
- User `dana`'s home directory (`/home/dana`) was accidentally changed to `root:root` with world-writable permissions (`0777`).
- Several orphaned files under `/srv/data` are still owned by a deleted user/group (`UID 9999` / `GID 9999`), alongside legitimate `root:root` documentation and `dana:dana` files that must remain untouched.

Audit the system, restore safe account and home directory permissions, and selectively reassign all unowned files under `/srv/data` to `dana:dana`.

Complete all configuration directly inside the live container, then click **Evaluate Environment** to grade your work.

# Requirements

1. **Restore `/etc/passwd` permissions**:
   - Ownership: `root:root`
   - Permissions: `0644`
2. **Restore `/etc/shadow` permissions**:
   - Ownership: `root:shadow`
   - Permissions: `0640`
3. **Restore `/etc/gshadow` permissions**:
   - Ownership: `root:shadow`
   - Permissions: `0640`
4. **Restore `/home/dana` ownership and permissions**:
   - Ownership: `dana:dana`
   - Permissions: `0750`
5. **Reassign orphaned files under `/srv/data`**:
   - Locate all unowned files under `/srv/data` (`-nouser` / `-nogroup`, previously owned by deleted UID `9999`) and change their ownership to `dana:dana`.
   - Do **not** alter ownership of legitimate `root:root` files under `/srv/data` (such as `/srv/data/README.md`).

# Verification Checklist

Before evaluating, you can verify your setup interactively:

- `stat -c '%n %U:%G %a' /etc/passwd /etc/shadow /etc/gshadow /home/dana`
- `find /srv/data \( -nouser -o -nogroup \)`
- `ls -laR /srv/data`
