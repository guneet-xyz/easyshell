# Problem Statement

The marketing team has discovered the space bar, and they love it. Your `/home` directory is now full of files like `final report (FINAL) v2.txt`, `my cat  photo.png` (two spaces, and nobody knows why), ` leading space.txt`, `trailing space.txt `, and `$HOME sweet $HOME.txt`.

Every script you write explodes on contact. `rm final report.txt` tries to delete a file called `final` and another called `report.txt`. A loop over unquoted `$(ls)` breaks filenames on every space. Last week a filename with `$` in it quietly expanded a variable, and you're still not over it.

Enough. Fix the filenames directly in `/home` inside your live terminal, then click **Evaluate Environment** to grade your work.

# Instructions

1. For every **regular file directly in `/home`** whose name contains a space, rename it by replacing **each** space with an underscore (`_`).
2. Every single space counts:
   - consecutive spaces become consecutive underscores: `my cat  photo.png` → `my_cat__photo.png`
   - leading and trailing spaces become underscores too: ` leading space.txt` → `_leading_space.txt`, `trailing space.txt ` → `trailing_space.txt_`
3. Keep every character other than spaces—including `'`, `$`, `(`, `)`, and `-`—completely unchanged.
4. Leave regular files without spaces (`budget.csv`, `README.txt`, `notes.txt`, `fine_already.txt`) untouched.
5. Do **not** rename directories (`Marketing Assets/`, `archive/`) and do **not** touch anything inside them, even though their names contain spaces.
6. Preserve every file's contents byte-for-byte.

# Example

| Before                          | After                           |
| ------------------------------- | ------------------------------- |
| `final report (FINAL) v2.txt`   | `final_report_(FINAL)_v2.txt`   |
| `my cat  photo.png`             | `my_cat__photo.png`             |
| `$HOME sweet $HOME.txt`         | `$HOME_sweet_$HOME.txt`         |
| `Marketing Assets/old logo.png` | `Marketing Assets/old logo.png` |

# Verification Checklist

Before clicking **Evaluate Environment**, inspect `/home` interactively:

- `ls -la /home`
- `ls -la "/home/Marketing Assets"`
