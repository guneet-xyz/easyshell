# Problem Statement

You are onboarding two engineers, `alice` and `bob`, onto a Linux server. They need a collaborative workspace under `/srv/devops` where every newly created file and subdirectory inherits group ownership and full group read/write/execute permissions for the `devops` team, while remaining completely inaccessible to other users. In addition, `alice` needs tightly scoped, passwordless `sudo` access to manage services with `/usr/bin/systemctl`.

Complete all configuration directly inside the live container, then click **Evaluate Environment** to grade your work.

# Requirements

1. **Create the `devops` group**: Create a local group named `devops`.
2. **Create users `alice` and `bob`**:
   - Both must be local users with `/bin/bash` as their login shell.
   - Both must have their own home directory created.
   - Both must belong to `devops` as a supplementary group.
3. **Create the shared directory `/srv/devops`**:
   - Ownership must be `root:devops`.
   - Permissions must be `2770` (`rwx` for owner and group, SGID bit set so new files inherit the `devops` group, and no permissions for others).
4. **Configure a default POSIX ACL on `/srv/devops`**:
   - Ensure newly created files and directories inside `/srv/devops` automatically grant `rwx` permissions to the `devops` group (`setfacl -d -m g:devops:rwx /srv/devops`).
5. **Configure scoped passwordless `sudo` for `alice`**:
   - Create `/etc/sudoers.d/alice` granting `alice` passwordless `sudo` specifically for `/usr/bin/systemctl` (do not grant wildcard `ALL` commands).
   - Ensure `/etc/sudoers.d/alice` is owned by `root:root`, has permissions `0440`, and passes `visudo -cf /etc/sudoers.d/alice`.

# Verification Checklist

Before evaluating, you can verify your setup interactively:

- `getent group devops`
- `id alice && id bob`
- `stat -c '%U:%G %a' /srv/devops`
- `getfacl /srv/devops`
- `visudo -cf /etc/sudoers.d/alice && sudo -l -U alice`
