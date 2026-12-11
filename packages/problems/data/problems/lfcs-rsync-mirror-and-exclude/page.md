# Problem Statement

You need to synchronize a web release directory `/srv/web-src/` into `/srv/web-mirror/` using `rsync`. The source tree contains temporary build files (`*.tmp`) and `.cache/` directories that must not be published, while `/srv/web-mirror/` currently holds outdated and obsolete files that must be removed.

Make all changes inside the live container, then click **Evaluate Environment** to grade your work.

# Requirements

1. **Mirror `/srv/web-src/` directly into `/srv/web-mirror/`**:
   - Files from `/srv/web-src/` must appear directly inside `/srv/web-mirror/` (for example `/srv/web-mirror/index.html`, not `/srv/web-mirror/web-src/index.html`).
2. **Preserve metadata and symlinks**:
   - Preserve file permissions, modification timestamps, and symbolic links (archive mode `-a`).
3. **Delete stale destination files**:
   - Remove extraneous files and directories in `/srv/web-mirror/` that no longer exist in `/srv/web-src/` (`--delete`).
4. **Exclude transient artifacts**:
   - Exclude all `*.tmp` files and all `.cache/` directories anywhere in the directory tree.

# Verification Checklist

Before evaluating, verify your setup interactively:

- `ls -la /srv/web-mirror`
- `stat -c '%a %Y %n' /srv/web-src/bin/deploy-hook.sh /srv/web-mirror/bin/deploy-hook.sh`
- `readlink /srv/web-mirror/current`
- `find /srv/web-mirror -name '*.tmp' -o -name '.cache'`
