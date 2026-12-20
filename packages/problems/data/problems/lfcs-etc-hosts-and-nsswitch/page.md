# Problem Statement

Local hostname resolution is broken: **`/etc/nsswitch.conf`** queries `dns` before `files`, **`/etc/hosts`** is missing internal mappings, and a stale entry points `api.internal` to `198.51.100.99`. Repair both files so internal names resolve via the local hosts database.

# Requirements

- Update **`/etc/nsswitch.conf`** so the **`hosts:`** line lists **`files`** before **`dns`**.
- Update **`/etc/hosts`** to:
  - Preserve **`127.0.0.1 localhost`**.
  - Map **`10.20.30.10`** to **`db.internal`** and short alias **`db`**.
  - Map **`10.20.30.20`** to **`cache.internal`** and short alias **`cache`**.
  - Remove the stale **`198.51.100.99`** entry and map **`api.internal`** to **`127.0.0.1`**.

# Notes

- In containers, `/etc/hosts` is bind-mounted; edit it in place rather than replacing it via atomic rename.
