# Problem Statement

Deduplicate identical files in `memes/` by keeping only the lexicographically first filename in each duplicate group.

# Requirements

- Inspect all files in `memes/` (contains only regular files, no subdirectories or hidden files; names may include spaces and parentheses).
- Group files with byte-for-byte identical contents (even a single trailing newline difference makes files distinct).
- In each duplicate group, keep **only** the file whose name sorts first in ASCII byte order (space before `-` and `.`, uppercase before lowercase; e.g., `frog (1).jpg` before `frog.jpg`) and delete all other copies.
- Leave unique files untouched.
