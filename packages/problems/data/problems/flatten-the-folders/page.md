# Problem Statement

Inspired by your boss's new passion for organizing, the intern has discovered folders. All of them. At once.

Every email attachment now gets saved like a Russian doll: `inbox/2024/q3/clients/acme/final/FINAL/invoice.pdf`. Seven folders deep, for one invoice. Finding anything takes longer than the meeting it's for, and your boss has started printing out `ls` output and "reviewing it offline".

He wants it fixed: every file in one flat folder (`/home/inbox/`). But after the Great `logs/` Deletion he trusts nobody, so nothing may lose track of where it came from. The folders a file was in have to survive as part of its name.

Flatten `/home/inbox/` in your live terminal, then click **Evaluate Environment** to grade your work.

# Instructions

1. Find every regular file inside a subdirectory of `/home/inbox/`, at any depth. Hidden files (like `acme/.DS_Store`), files inside hidden folders (like `.archive/2023/invoice.pdf`), and extensionless files (like `initech/2024/TPS-COVER-SHEET`) count too.
2. Move each one directly into `/home/inbox/`. Its new name is its path relative to `inbox/`, with **every** `/` replaced by a `-`:
   - `inbox/2024/q3/clients/acme/draft.txt` becomes `inbox/2024-q3-clients-acme-draft.txt`
   - `inbox/.archive/2023/invoice.pdf` becomes `inbox/.archive-2023-invoice.pdf`
3. Keep the rest of the name and contents intact, spaces and parentheses included:
   - `inbox/Q3 Reports/final draft (2).pdf` becomes `inbox/Q3 Reports-final draft (2).pdf`
4. Files already directly inside `/home/inbox/` (`README.txt`, `invoice.pdf`, `top level file.txt`, `welcome.txt`) stay as they are, and `/home/notes.txt` must not change.
5. Empty folders left behind inside `/home/inbox/` don't matter—delete them or keep them, the verifier ignores empty directories.

# Example

Before:

```
inbox/
├── todo.txt
├── acme/
│   └── invoice.pdf
└── 2024/
    └── q3/
        └── report.txt
```

After:

```
inbox/
├── 2024-q3-report.txt
├── acme-invoice.pdf
└── todo.txt
```

# Constraints

- No two files end up with the same flattened name.
- No file or folder name contains a newline.

# Verification Checklist

Before clicking **Evaluate Environment**, inspect `/home/inbox/`:

- `find /home/inbox -mindepth 2 -type f` (should print nothing)
- `ls -la /home/inbox`
