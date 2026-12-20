# Problem Statement

`systemd-journald` is configured for volatile storage via `/etc/systemd/journald.conf.d/easyshell.conf`, and **`app-worker.service`** targets a missing custom unit **`app-stack.target`**. Enable persistent journald logging and create and activate **`app-stack.target`**.

# Requirements

- Create **`/etc/systemd/journald.conf.d/persistent.conf`** (sorting after `easyshell.conf`) with `[Journal]` configuring:
  - `Storage=persistent`
  - `SystemMaxUse=128M`
  - `MaxRetentionSec=7day`
- Ensure **`/var/log/journal`** exists, **`systemd-journald`** is active, and live `.journal` files are flushed to `/var/log/journal/<machine-id>/`.
- Create **`/etc/systemd/system/app-stack.target`** with `[Unit]` declaring `Requires=multi-user.target`, `After=multi-user.target`, and `AllowIsolate=yes`.
- Reload `systemd`, wire **`app-worker.service`** into `app-stack.target` (`Wants`), and ensure both **`app-stack.target`** and **`app-worker.service`** are **`active`**.
