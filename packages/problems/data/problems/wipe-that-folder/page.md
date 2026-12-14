# Problem Statement

Turns out there are more logs than you thought—a whole folder of them, nested by year and even containing hidden files! Your task is to **delete the entire `/home/logs/` folder** and everything inside it, while leaving all other files and folders in `/home` untouched.

Run your command in the live terminal, then click **Evaluate Environment** to grade your work.

# Instructions

1. Recursively remove `/home/logs/` and every file, hidden file, and subdirectory inside it so `/home/logs` no longer exists at all.
2. Leave all other top-level files (`README.md`, `report.txt`, `data.csv`, `script.sh`) and sibling directories (`/home/system/`, `/home/user/`) completely untouched.

# Verification Checklist

Before clicking **Evaluate Environment**, inspect `/home`:

- `ls -la /home`
- `ls -la /home/system /home/user`
