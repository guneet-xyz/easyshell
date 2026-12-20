# Problem Statement

Convert all `.mdx` files in the current directory tree to `.md` files.

# Requirements

- Recursively find every regular file ending in `.mdx` at any depth in the current directory tree.
- Rename each file by changing only its trailing `.mdx` extension to `.md`, preserving its directory path, base filename, and contents.
- Leave all other files and directories untouched.
