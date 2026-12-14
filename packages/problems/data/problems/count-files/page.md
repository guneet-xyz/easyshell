# Problem Statement

You need to find out how many regular files live inside `/home/workspace/` and all of its subdirectories. Yes, count the hidden files and files inside hidden folders too! Directories don't count—only regular files.

Run your command in the live terminal, then click **Evaluate Environment** to grade your work.

# Instructions

1. Count every regular file inside `/home/workspace/` (i.e. `workspace/` from `/home`) recursively, including hidden files and files inside hidden directories.
2. Exclude directories from the count.
3. Save the resulting integer (just the number) to `/home/file-count.txt` (i.e. `file-count.txt` in `/home`).
4. Leave all files under `/home/workspace/` untouched.

# Verification Checklist

Before clicking **Evaluate Environment**, check your output file:

- `cat /home/file-count.txt`
