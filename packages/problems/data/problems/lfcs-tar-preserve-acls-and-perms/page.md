# Problem Statement

Standard `tar -czf` and `tar -xzf` silently drop POSIX ACLs and extended attributes. Before migrating `/srv/project`, you must back it up into `/srv/backups/project.tar.gz` while preserving file ownership (`builder:devs`), permissions (including `0640` file modes and `2750` SGID directories), and POSIX ACLs (`user:auditor:r--`), then verify the backup by restoring it cleanly into `/srv/restored/project`.

Complete all steps directly inside the live container, then click **Evaluate Environment** to grade your work.

# Requirements

1. **Inspect `/srv/project`**: Note the ownership (`builder:devs`), modes (`2750` on directories, `0640` on files), and the POSIX ACL (`user:auditor:r--`) on `/srv/project/reports/audit.txt`.
2. **Create an ACL-preserving gzipped tar archive**:
   - Archive `/srv/project` into `/srv/backups/project.tar.gz` with permissions, ownership, extended attributes, and POSIX ACLs preserved (`tar --acls --xattrs -cpzf ...`).
3. **Restore cleanly into `/srv/restored/project`**:
   - Extract `/srv/backups/project.tar.gz` so the restored project tree lives at `/srv/restored/project` (with `/srv/restored/project/configs/app.conf` and `/srv/restored/project/reports/audit.txt`).
   - Preserve ownership (`builder:devs`), SGID directory modes (`2750`), file modes (`0640`), and the `user:auditor:r--` POSIX ACL on `/srv/restored/project/reports/audit.txt`.

# Verification Checklist

Before evaluating, you can verify your setup interactively:

- `tar -tzf /srv/backups/project.tar.gz`
- `stat -c '%U:%G %a %n' /srv/restored/project /srv/restored/project/configs /srv/restored/project/configs/app.conf /srv/restored/project/reports /srv/restored/project/reports/audit.txt`
- `getfacl /srv/restored/project/reports/audit.txt`
- `diff -r /srv/project /srv/restored/project`
