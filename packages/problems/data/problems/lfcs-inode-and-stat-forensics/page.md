# Problem Statement

An incident response team captured a directory tree under `/srv/forensics/` for metadata triage. File extensions cannot be trusted: one `.txt` file is actually a disguised shell script, several files across subdirectories are hard links sharing the same inode as `/srv/forensics/anchor.dat` (while another file is only an independent copy with identical contents), and the files have varied modification timestamps.

Use `file`, `stat`, and `find` to collect three forensic answers directly inside the live container, then click **Evaluate Environment** to grade your work.

# Requirements

1. **Identify the disguised script**:
   - Inspect the files under `/srv/forensics/` with `file` to locate the `.txt` file that is actually a shell script (`Bourne-Again shell script`).
   - Write its full path to `/srv/forensics/disguised.txt`.
2. **Find all hardlink aliases of `/srv/forensics/anchor.dat`**:
   - Use `stat` and `find -inum` (or `find -samefile`) to locate every path under `/srv/forensics/` sharing the exact same inode as `/srv/forensics/anchor.dat` (including `/srv/forensics/anchor.dat` itself, and excluding independent copies that have different inodes).
   - Write the sorted full paths (one per line) to `/srv/forensics/aliases.txt`.
3. **Identify the newest original regular file**:
   - Find the most recently modified regular file among the pre-existing forensic files under `/srv/forensics/` (be sure to check timestamps **before** creating your output `.txt` files, or exclude `disguised.txt`, `aliases.txt`, and `newest.txt`).
   - Write **only its filename** (basename, without directory prefix) to `/srv/forensics/newest.txt`.

# Verification Checklist

Before evaluating, you can verify your setup interactively:

- `cat /srv/forensics/disguised.txt && file "$(cat /srv/forensics/disguised.txt)"`
- `cat /srv/forensics/aliases.txt`
- `xargs -a /srv/forensics/aliases.txt stat -c '%i %n'`
- `cat /srv/forensics/newest.txt`
