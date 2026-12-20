# Problem Statement

Configure PAM resource limits via **`/etc/security/limits.d/app-limits.conf`** for the **`appworkers`** group and **`appuser`** service account so new login sessions enforce higher file descriptor limits, a process cap, and disabled core dumps.

# Requirements

- Create local group **`appworkers`** and local user **`appuser`** with login shell **`/bin/bash`**, a home directory, and supplementary membership in **`appworkers`**.
- Create **`/etc/security/limits.d/app-limits.conf`** owned by **`root:root`** with safe permissions (**`0644`**), clean 4-column `limits.conf` syntax, and no duplicate or conflicting entries:
  - `@appworkers soft nofile 4096`
  - `@appworkers hard nofile 8192`
  - `@appworkers hard nproc 256`
  - `appuser hard core 0`
- A fresh login session for **`appuser`** must actively enforce soft `nofile` **`4096`**, hard `nofile` **`8192`**, hard `nproc` **`256`**, and hard `core` **`0`**.
