# Problem Statement

Log files are **all over the place**, scattered across `/home` and nested subdirectories—some even have spaces in their names! Your task is to **find every `.log` file** in `/home` and move them all directly into a single folder `/home/logs/`, without disturbing any other files.

Complete the cleanup in your live terminal, then click **Evaluate Environment** to grade your work.

# Instructions

1. Create the directory `/home/logs/` (i.e. `logs/` in `/home`) if it does not exist.
2. Locate **all regular files ending in `.log`** anywhere under `/home` (at any depth, including filenames containing spaces).
3. Move them directly into `/home/logs/` (keeping their original filenames and contents).
4. Leave all non-`.log` files (such as `notes.txt`, `config.yaml`, `logger.txt`, etc.) untouched in their original locations.

> Note: All `.log` files have unique filenames, so there are no collisions when moving them into `logs/`.

# Verification Checklist

Before clicking **Evaluate Environment**, double-check your work:

- `ls -la /home/logs`
- `find /home -type f -name '*.log'`
