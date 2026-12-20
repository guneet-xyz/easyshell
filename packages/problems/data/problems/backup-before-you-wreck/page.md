# Problem Statement

Create a complete backup copy of the `project/` directory named `project.bak/` in the current directory.

# Requirements

- Copy `project/` to a new sibling directory `project.bak/` (so `project/README.md` becomes `project.bak/README.md`, not `project.bak/project/README.md`).
- Preserve every file and subdirectory at any depth with identical names and contents, including hidden files, hidden directories, empty files, and names containing spaces.
- Leave `project/` and all other files in the current directory untouched.
