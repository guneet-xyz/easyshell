# Problem Statement

Harden the server's default file creation mask from `022` to **`0027`** so newly created files and directories are never world-accessible for login sessions, including the pre-created user **`tester`**.

# Requirements

- Update **`/etc/login.defs`** so the active **`UMASK`** setting is **`027`** (or **`0027`**) with no conflicting active `UMASK` lines.
- Create **`/etc/profile.d/umask.sh`** owned by **`root:root`** and readable by non-root users (mode **`0644`**), setting **`umask 0027`** (or **`027`**).
- A fresh login shell for **`tester`** must report umask **`0027`**, create new regular files with mode **`640`**, and create new directories with mode **`750`**.
