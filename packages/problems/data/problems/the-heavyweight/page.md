# Problem Statement

Your boss storms over, holding a printout of a dashboard. A printout. Of a dashboard.

"Disk usage: **99%**! The server is going to explode! Find out what's eating the disk and fix it!"

The usual suspect is `/home/storage/`: years of backups, logs, hidden caches, and folders nobody dares to open. You have a hunch there's one enormous file in there that's to blame. Before anything gets deleted, you want its exact path written down so you can show the boss the culprit. (And no, you're not just deleting `logs/` again. You remember how that went.)

Track down the culprit in your live terminal, then click **Evaluate Environment** to grade your work.

# Instructions

1. Find the **largest regular file** (by exact size in bytes) anywhere under `/home/storage/`, at any depth.
2. Include hidden files and files inside hidden folders (names starting with `.`).
3. Watch out for file and folder names containing spaces and parentheses—preserve the full path!
4. Only regular files count (not directories).
5. Save the winning file's path (starting with `storage/` or `/home/storage/`, nothing else) to `/home/heaviest.txt` (i.e. `heaviest.txt` in `/home`).
6. Leave all files under `/home/storage/` untouched.

# Verification Checklist

Before clicking **Evaluate Environment**, inspect your output:

- `cat /home/heaviest.txt`
