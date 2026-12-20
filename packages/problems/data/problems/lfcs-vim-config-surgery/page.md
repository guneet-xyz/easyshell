# Problem Statement

Back up **`/etc/app/service.conf`** before editing, then strip comments, blank lines, duplicate keys, and the deprecated `[legacy]` section so only the clean production `[service]` configuration remains.

# Requirements

- Copy the unmodified original **`/etc/app/service.conf`** to **`/etc/app/service.conf.bak`** before making any edits.
- Remove all `#` comment lines, blank lines, duplicate keys, and the entire **`[legacy]`** section (header and keys) from **`/etc/app/service.conf`**.
- Leave **`/etc/app/service.conf`** with **7 lines total**: header **`[service]`** on line 1 followed by 6 unique `key = value` entries:
  - `name = orders-api`
  - `port = 8443`
  - `host = 0.0.0.0`
  - `log_level = warn`
  - `tls_enabled = true`
  - `workers = 4`
