# Problem Statement

Your operations team needs a shared upload dropzone at `/srv/dropzone` for members of the `staff` group (`sara` and `tom`). Both users must be able to create files inside `/srv/dropzone`, while non-members must have zero access. Crucially, `sara` and `tom` must **not** be able to delete or rename each other's files in `/srv/dropzone`.

Complete all configuration directly inside the live container, then click **Evaluate Environment** to grade your work.

# Requirements

1. **Ensure the `staff` group exists**: Verify `staff` exists in `/etc/group` (Debian/Ubuntu includes a `staff` group by default; `groupadd -f staff` safely ensures it exists without failing).
2. **Create users `sara` and `tom`**:
   - Both must be local users with `/bin/bash` as their login shell and home directories created.
   - Both must be members of the `staff` group.
3. **Create `/srv/dropzone`**:
   - Ownership must be `root:staff`.
   - Permissions must be `1770` (`rwx` for owner and group, sticky bit set, and no permissions for others).
4. **Verify sticky-bit behavior**:
   - Both `sara` and `tom` can create files in `/srv/dropzone`.
   - Neither `sara` nor `tom` can delete the other user's files in `/srv/dropzone`.

# Verification Checklist

Before evaluating, you can verify your setup interactively:

- `getent group staff`
- `id sara && id tom`
- `stat -c '%U:%G %a %A' /srv/dropzone`
- `su -s /bin/sh sara -c 'touch /srv/dropzone/test-sara' && su -s /bin/sh tom -c 'rm -f /srv/dropzone/test-sara'` (the `rm` should fail with Permission denied; clean up `/srv/dropzone/test-sara` afterwards)
