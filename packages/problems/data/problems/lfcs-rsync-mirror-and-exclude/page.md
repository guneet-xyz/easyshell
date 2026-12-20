# Problem Statement

Mirror web release files from **`/srv/web-src/`** into **`/srv/web-mirror/`** while preserving metadata and symlinks, removing obsolete files from the destination, and excluding temporary build artifacts.

# Requirements

- Synchronize the contents of **`/srv/web-src/`** directly into **`/srv/web-mirror/`** (for example, `/srv/web-mirror/index.html`—do **not** nest `/srv/web-mirror/web-src/`).
- Preserve file permissions, modification timestamps, and symbolic links.
- Remove stale files and directories in **`/srv/web-mirror/`** that no longer exist in **`/srv/web-src/`**.
- Exclude all **`*.tmp`** files and **`.cache/`** directories anywhere in the tree.
