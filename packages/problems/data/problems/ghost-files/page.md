# Problem Statement

Delete every empty regular file (0 bytes) anywhere under the current directory tree.

# Requirements

- Recursively remove all regular files of **exact size 0 bytes** in the current directory and all subdirectories, including hidden files, files inside hidden directories, and paths containing spaces.
- Preserve every non-empty file untouched (including files containing only a single space or newline).
- Do not delete any directories, even if they become empty.
