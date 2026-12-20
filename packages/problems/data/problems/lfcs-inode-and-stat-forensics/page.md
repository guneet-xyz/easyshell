# Problem Statement

Perform metadata forensics on **`/srv/forensics/`**, where file extensions are unreliable, multiple hard links share `/srv/forensics/anchor.dat`'s inode alongside an independent copy, and files have distinct modification times.

# Requirements

- **`/srv/forensics/disguised.txt`**: write the full path of the `.txt` file under `/srv/forensics/` that is actually a shell script.
- **`/srv/forensics/aliases.txt`**: write the sorted full paths (one per line) of every file under `/srv/forensics/` sharing the exact inode of **`/srv/forensics/anchor.dat`** (including `/srv/forensics/anchor.dat` itself, excluding independent copies).
- **`/srv/forensics/newest.txt`**: write **only the filename (basename)** of the most recently modified pre-existing regular file under `/srv/forensics/` (excluding your three newly written report files).
