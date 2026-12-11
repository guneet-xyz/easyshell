# Problem Statement

Your site reliability team needs a least-privilege `sudo` policy for the `ops` group so on-call engineers like `omar` can restart Nginx and inspect logs without a password—and without gaining unrestricted root shell access.

Complete all configuration directly inside the live container, then click **Evaluate Environment** to grade your work.

# Requirements

1. **Create the `ops` group**: Create a local group named `ops`.
2. **Create user `omar`**:
   - Login shell must be `/bin/bash`.
   - Home directory must be created (`/home/omar`).
   - Add `omar` to `ops` as a supplementary group.
3. **Create `/etc/sudoers.d/ops`**:
   - Owned by `root:root` with permissions `0440`.
   - Must pass `visudo -cf /etc/sudoers.d/ops` and `visudo -c`.
   - Must grant the **`%ops` group** (not `omar` directly) passwordless `sudo` (`NOPASSWD:`) **strictly and only** for these two commands:
     - `/usr/bin/systemctl restart nginx`
     - `/usr/bin/journalctl`
   - Do **not** grant `ALL`, shell wildcards (`*`), or any additional commands.

# Verification Checklist

Before evaluating, you can verify your setup interactively:

- `getent group ops && id omar`
- `stat -c '%U:%G %a' /etc/sudoers.d/ops`
- `visudo -cf /etc/sudoers.d/ops && visudo -c`
- `sudo -l -U omar`
