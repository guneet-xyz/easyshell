# Problem Statement

List all file paths stored inside `backup.zip` without extracting the archive.

# Requirements

- Inspect `backup.zip` without extracting any files or modifying the current directory.
- Print the stored path of every **file** inside the archive (including hidden files, empty files, and paths containing spaces), one per line.
- Exclude directory-only entries (such as `dump/`).
- Sort the output in ASCII byte order (uppercase letters before lowercase letters).

# Example

If `backup.zip` contains `README.txt`, `dump/`, and `dump/users.sql`:

```
README.txt
dump/users.sql
```
