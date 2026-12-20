# Problem Statement

Find and print the path of the single largest regular file under `storage/`.

# Requirements

- Search recursively under `storage/` at any depth for the regular file with the largest size in bytes (always unique).
- Include hidden files, files inside hidden directories, and paths containing spaces; exclude directories.
- Print only the winning file's path starting with `storage/` (for example, `storage/backups/db.sql`).
