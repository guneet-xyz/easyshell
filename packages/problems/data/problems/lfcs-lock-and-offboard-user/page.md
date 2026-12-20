# Problem Statement

Offboard local user **`former`** without deleting the account, revoke their interactive and administrative access, and archive **`/home/former/work`** under **`/srv/archive/former`** owned by the existing **`archive:archive`** account.

# Requirements

- Keep user **`former`** in `/etc/passwd`, lock their password, change their login shell to **`/usr/sbin/nologin`**, and remove them from the **`sudo`** group.
- Copy or move all contents of **`/home/former/work`**—including subdirectories and hidden dotfiles—directly into **`/srv/archive/former`** (e.g., `/srv/archive/former/report.txt`, not nested under `work/`).
- Recursively set ownership of **`/srv/archive/former`** and all archived files and subdirectories to **`archive:archive`**.
