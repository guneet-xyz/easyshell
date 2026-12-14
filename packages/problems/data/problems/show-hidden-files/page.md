# Problem Statement

Ever wondered what secrets a directory is hiding? In Unix-like systems, files and folders that start with a dot (`.`) are hidden by default. Your mission, should you choose to accept it, is to expose every undercover file and folder lurking inside `/home/workspace/`—including everything nested inside hidden folders—while ignoring normal visible files like `config.json` or `multiple.dots.in.filename.txt`.

Run your command in the live terminal, then click **Evaluate Environment** to grade your work.

# Instructions

1. Find every hidden file and hidden folder (names starting with `.`) inside `/home/workspace/`.
2. Recursively include the **entire contents** of every hidden folder (even files inside them whose own names don't start with `.`, such as `workspace/.hidden_folder/data.txt`).
3. Do **not** include normal visible files or visible directories that aren't inside a hidden folder (and do not include `.` or `..`).
4. Sort the paths in alphabetical order and save them (one per line) to `/home/hidden-files.txt` (i.e. `hidden-files.txt` in `/home`), using paths under `workspace/` (like `workspace/.config.json`) or `/home/workspace/`.

# Verification Checklist

Before clicking **Evaluate Environment**, inspect your report:

- `cat /home/hidden-files.txt`
- `wc -l /home/hidden-files.txt`
