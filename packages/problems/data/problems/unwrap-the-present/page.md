# Problem Statement

Extract `present.tar.gz` into the current directory and remove the archive file afterwards.

# Requirements

- Extract all contents of `present.tar.gz` into the current directory, preserving stored paths, subdirectories, and hidden files (e.g., `box/socks.txt` extracts to `./box/socks.txt`).
- Delete `present.tar.gz` and any intermediate archive files (such as `present.tar`) after extraction.
- Leave all other pre-existing files in the current directory untouched.
