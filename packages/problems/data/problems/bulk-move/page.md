# Problem Statement

Collect all `.log` files scattered across the current directory tree into a single `logs/` directory.

# Requirements

- Create the `logs/` directory if it does not already exist.
- Recursively locate every file ending in `.log` anywhere in the directory tree and move it directly into `logs/`, keeping its original filename (assume no filename collisions).
- Leave all other files and directories untouched.
