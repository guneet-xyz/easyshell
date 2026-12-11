# Problem Statement

Your organization's hardening baseline requires that newly created files and directories never be world-readable (`other` must have zero permissions). Currently, the server uses the default `022` umask, which leaves new files as `644` and new directories as `755`.

Configure a system-wide default umask of **`0027`** across both `/etc/login.defs` and `/etc/profile.d/umask.sh`, and verify that a newly spawned login shell for the pre-created user `tester` reports `0027` and creates files as `640` and directories as `750`.

Complete all configuration directly inside the live container, then click **Evaluate Environment** to grade your work.

# Requirements

1. **Configure `/etc/login.defs`**:
   - Update the active `UMASK` setting in `/etc/login.defs` to `027` (or `0027`).
   - Do not leave a conflicting active `UMASK 022` line in `/etc/login.defs`.
2. **Create `/etc/profile.d/umask.sh`**:
   - Create `/etc/profile.d/umask.sh` owned by `root:root` with readable permissions (`0644`) so `/etc/profile` sources it for all login shells.
   - Set `umask 0027` inside `/etc/profile.d/umask.sh`.
3. **Verify effective login shell umask and permissions**:
   - A newly spawned login shell (`su -l tester -c 'umask'`) must output `0027`.
   - New regular files created inside that login shell must receive permissions `640` (`-rw-r-----`).
   - New directories created inside that login shell must receive permissions `750` (`drwxr-x---`).

# Verification Checklist

Before evaluating, you can verify your setup interactively:

- `grep -E '^[[:space:]]*UMASK' /etc/login.defs`
- `ls -l /etc/profile.d/umask.sh && cat /etc/profile.d/umask.sh`
- `su -l tester -c 'umask'`
- `su -l tester -c 'd=$(mktemp -d); touch "$d/f"; mkdir "$d/sub"; stat -c "%a %n" "$d/f" "$d/sub"; rm -rf "$d"'`
