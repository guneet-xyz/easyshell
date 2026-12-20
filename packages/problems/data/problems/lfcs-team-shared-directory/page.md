# Problem Statement

Onboard engineers **`alice`** and **`bob`** into a shared **`devops`** workspace at **`/srv/devops`** with automatic group inheritance and full group access, and grant **`alice`** scoped passwordless `sudo` for `/usr/bin/systemctl`.

# Requirements

- Create local group **`devops`**.
- Create local users **`alice`** and **`bob`**, each with login shell **`/bin/bash`**, a home directory, and supplementary membership in **`devops`**.
- Create directory **`/srv/devops`** owned by **`root:devops`** with mode **`2770`** (SGID set, no access for others).
- Set a default POSIX ACL on **`/srv/devops`** granting unmasked effective **`rwx`** permissions to group **`devops`**.
- Create **`/etc/sudoers.d/alice`** owned by **`root:root`** with mode **`0440`** and valid sudoers syntax, granting **`alice`** passwordless (`NOPASSWD`) `sudo` strictly for **`/usr/bin/systemctl`** (no wildcard `ALL` commands).
