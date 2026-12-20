# Problem Statement

Create a shared upload dropzone at **`/srv/dropzone`** for members of group **`staff`** (**`sara`** and **`tom`**) where both can upload files, non-members have no access, and neither user can delete the other's files.

# Requirements

- Ensure local group **`staff`** exists.
- Create local users **`sara`** and **`tom`**, each with login shell **`/bin/bash`**, a home directory, and membership in group **`staff`**.
- Create directory **`/srv/dropzone`** owned by **`root:staff`** with exact mode **`1770`** (sticky bit set, `rwx` for owner and group, no access for others).
- Both **`sara`** and **`tom`** must be able to create files inside **`/srv/dropzone`** while being prevented from deleting each other's files.
