# Problem Statement

Your deployment directory `/srv/links/` needs link maintenance before a release cutover. You must link the release binary using a hard link so both paths reference the exact same inode, point a symbolic link at the active `v2` release directory, clean out dangling (broken) symlinks without touching valid entries, and record the shared inode number for auditing.

Complete all changes directly inside the live container, then click **Evaluate Environment** to grade your work.

# Requirements

1. **Create a hard link**: Create `/srv/links/release.hard` as a hard link to `/srv/links/app.bin` (both paths must share the exact same inode number and have a link count of at least `2`).
2. **Create a symbolic link**: Create `/srv/links/current` as a symbolic link resolving to `/srv/links/releases/v2`.
3. **Remove broken symlinks safely**: Delete all broken (dangling) symbolic links under `/srv/links/broken/`, while preserving valid symlinks (`valid-v1.lnk`) and regular files (`keep.txt`).
4. **Record the shared inode number**: Write the numeric inode of `/srv/links/app.bin` (and `/srv/links/release.hard`) into `/srv/links/inode.txt`.

# Verification Checklist

Before evaluating, you can verify your setup interactively:

- `stat -c '%i %h %F %n' /srv/links/app.bin /srv/links/release.hard`
- `ls -ld /srv/links/current && readlink -f /srv/links/current`
- `find /srv/links/broken -xtype l` (should print nothing)
- `ls -la /srv/links/broken` (should still contain `valid-v1.lnk` and `keep.txt`)
- `cat /srv/links/inode.txt`
