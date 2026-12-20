# Problem Statement

One-off scheduler **`atd.service`** is disabled and `/etc/at.deny` allows ordinary users (including **`contractor`**) to schedule jobs. Enable `atd`, restrict access strictly to **`root`** and **`opsadmin`**, and queue a deferred report job for **`opsadmin`**.

# Requirements

- Ensure **`atd.service`** is both **`active`** and **`enabled`**.
- Create **`/etc/at.allow`** containing **only** **`root`** and **`opsadmin`** (one username per line) and remove **`/etc/at.deny`**.
- Verify unprivileged user **`contractor`** is denied `at`/`atq` access.
- Queue a one-off `at` job owned by **`opsadmin`** (e.g., scheduled for `now + 2 hours`) that invokes **`/usr/local/bin/nightly-report`**.
