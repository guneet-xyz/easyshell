# Problem Statement

An employee with the local account `former` has left the company. The account currently has an active password, an interactive `/bin/bash` shell, membership in the `sudo` group, and project files stored in `/home/former/work`. A dedicated service account `archive` (primary group `archive`) already exists on the system for retaining offboarded user data.

You must disable access for `former` without deleting the account (for audit trails) and transfer their work files into `/srv/archive/former`.

Complete all configuration directly inside the live container, then click **Evaluate Environment** to grade your work.

# Requirements

1. **Lock the `former` account**: Lock `former`'s password (`usermod -L former` or `passwd -l former`) while keeping the account present in `/etc/passwd`.
2. **Disable interactive login**: Change `former`'s login shell to `/usr/sbin/nologin`.
3. **Revoke administrative privileges**: Remove `former` from the `sudo` group.
4. **Archive `/home/former/work`**:
   - Copy or move all contents of `/home/former/work` (including subdirectories and hidden dotfiles) into `/srv/archive/former` so that `/home/former/work/report.txt` is located at `/srv/archive/former/report.txt` (do not nest an extra `work/` folder inside `/srv/archive/former`).
   - Recursively set ownership of `/srv/archive/former` and all archived files and subdirectories to `archive:archive`.

# Verification Checklist

Before evaluating, you can verify your setup interactively:

- `passwd -S former`
- `getent passwd former`
- `id former`
- `ls -laR /srv/archive/former`
- `find /srv/archive/former \( ! -user archive -o ! -group archive \)`
