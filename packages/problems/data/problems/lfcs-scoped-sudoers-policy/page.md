# Problem Statement

Configure a least-privilege `sudo` policy for the **`ops`** group so member **`omar`** can restart Nginx and read system logs without a password and without broad root privileges.

# Requirements

- Create local group **`ops`**.
- Create local user **`omar`** with login shell **`/bin/bash`**, home directory **`/home/omar`**, and supplementary membership in **`ops`**.
- Create **`/etc/sudoers.d/ops`** owned by **`root:root`** with mode **`0440`** and valid sudoers syntax.
- Grant the **`%ops`** group (not **`omar`** directly) passwordless (`NOPASSWD:`) `sudo` **strictly and only** for:
  - `/usr/bin/systemctl restart nginx`
  - `/usr/bin/journalctl`
- Do **not** grant `ALL`, shell wildcards (`*`), or any additional commands.
