# Problem Statement

Oops! After you deleted the entire `logs/` folder, your boss yelled at you for wiping out files inside `logs/` that weren't logs at all (like `archive.zip`, `old_data.json`, and `log-config.yaml`). Good thing you had that backup.

This time, be surgical: delete **only** files ending in `.log` wherever they hide under `/home` (top-level, nested subdirectories, hidden `.log` files, and `.log` files with spaces in their names), while keeping every other file completely intact.

Run your command in the live terminal, then click **Evaluate Environment** to grade your work.

# Instructions

1. Recursively find **all regular files ending in `.log`** anywhere under `/home` (including nested folders, hidden `.log` files, and filenames with spaces).
2. **Permanently remove** every matching `.log` file.
3. Leave every non-`.log` file (including files inside `/home/logs/` such as `debug.txt`, `archive.zip`, `old_data.json`, `notes.txt`, and `log-config.yaml`) completely untouched.

# Verification Checklist

Before clicking **Evaluate Environment**, verify that no `.log` files remain while non-log files survived:

- `find /home -type f -name '*.log'`
- `ls -la /home/logs`
