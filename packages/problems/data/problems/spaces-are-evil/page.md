# Problem Statement

Rename every regular file directly in the current directory whose filename contains spaces, replacing each space with an underscore (`_`).

# Requirements

- Rename only **regular files directly in the current directory** whose names contain spaces (assume no hidden files and no name collisions).
- Replace every individual space with `_`, including consecutive, leading, and trailing spaces (`my cat  photo.png` → `my_cat__photo.png`, ` notes.txt` → `_notes.txt`).
- Preserve all other special characters (such as `'`, `$`, `(`, `)`) and file contents unchanged.
- Do not rename directories, files inside subdirectories, or files without spaces.

# Example

| Before                        | After                         |
| ----------------------------- | ----------------------------- |
| `final report (FINAL) v2.txt` | `final_report_(FINAL)_v2.txt` |
| `my cat  photo.png`           | `my_cat__photo.png`           |
| `Marketing Assets/logo.png`   | `Marketing Assets/logo.png`   |
