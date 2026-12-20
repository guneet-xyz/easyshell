# Problem Statement

Organize all top-level files inside `downloads/` into subdirectories named after each file's extension.

# Requirements

- Process only **regular files directly inside `downloads/`**; leave existing subdirectories of `downloads/` and everything outside `downloads/` untouched.
- Move each file (preserving its filename) into `downloads/<ext>/`, creating the directory if needed or adding to it if it already exists:
  - `<ext>` is the text after the **last** `.`, ignoring any leading `.` (`archive.tar.gz` → `gz/`, `.secret-plans.txt` → `txt/`).
  - Preserve case (`photo.JPG` → `JPG/`, `photo.jpg` → `jpg/`).
  - Files without an extension (no `.`, or only a leading `.` like `.DS_Store`) go to `downloads/misc/`.
- Assume no filename ends with `.` and no filename collides with a destination folder name.
