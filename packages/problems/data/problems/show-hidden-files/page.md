# Problem Statement

List all hidden files, hidden directories, and everything inside hidden directories under the current directory.

# Requirements

- Find every file and directory under the current directory whose path contains a hidden component (a name starting with `.`), including the hidden directory itself and all entries nested inside it recursively.
- Print paths prefixed with `./` (for example, `./.config.json` or `./.hidden/data.txt`), one per line.
- Sort the output in ASCII byte order.
