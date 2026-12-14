# Problem Statement

Files can hide anywhere inside a nested directory tree, and it's your job to track them down. Inside `/home/workspace/`, multiple files named `target.txt` are scattered across different subdirectories—alongside decoy files like `not-target.txt` and `target.txt.bak`.

Complete the search inside your live terminal, then click **Evaluate Environment** to grade your work.

# Instructions

1. Search recursively inside `/home/workspace/` (i.e. `workspace/` from your home directory) for every regular file named **exact** `target.txt`.
2. Sort the matching paths in alphabetical order.
3. Save the sorted paths (one per line) to `/home/found.txt` (i.e. `found.txt` in `/home`).
4. Include each file's path under `workspace/` (either relative to `/home`, like `workspace/configs/target.txt`, or absolute, like `/home/workspace/configs/target.txt`).

# Verification Checklist

Before clicking **Evaluate Environment**, you can check your result interactively:

- `cat /home/found.txt`
- `wc -l /home/found.txt`
