# Problem Statement

Prepare **`/srv/links/`** for a release cutover by linking the release binary and active directory, removing broken symlinks safely, and recording the shared inode number.

# Requirements

- Create hard link **`/srv/links/release.hard`** to **`/srv/links/app.bin`** so both paths share the exact same inode and have a link count of at least `2`.
- Create symbolic link **`/srv/links/current`** resolving to **`/srv/links/releases/v2`**.
- Delete all broken (dangling) symbolic links under **`/srv/links/broken/`** while keeping **`/srv/links/broken/valid-v1.lnk`** and **`/srv/links/broken/keep.txt`** intact.
- Write the numeric inode of **`/srv/links/app.bin`** into **`/srv/links/inode.txt`**.
