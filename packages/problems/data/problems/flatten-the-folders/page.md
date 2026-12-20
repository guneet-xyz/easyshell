# Problem Statement

Flatten all nested files inside `inbox/` into the top level of `inbox/`, encoding their relative subdirectory path into each filename.

# Requirements

- Find every regular file inside any subdirectory of `inbox/` at any depth, including hidden files and files inside hidden directories (assume no filename collisions or newlines in names).
- Move each file directly into `inbox/` with every `/` in its path relative to `inbox/` replaced by `-`, preserving spaces and other characters (e.g., `inbox/2024/q3/invoice.pdf` → `inbox/2024-q3-invoice.pdf`).
- Leave files already directly in `inbox/` and everything outside `inbox/` untouched (leftover empty directories are ignored).

# Example

`inbox/2024/q3/report.txt` → `inbox/2024-q3-report.txt`
