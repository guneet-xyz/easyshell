# Problem Statement

Remember the Great `logs/` Deletion? You ran `rm -r logs`, your boss discovered that half of "his logs" were not logs at all, and you only survived because a backup happened to exist. Happened to. By pure luck.

Your boss has since read one (1) blog post about disaster recovery and now considers himself an expert. A laminated sign has appeared above your desk:

> **RULE #1: NOBODY TOUCHES `project/` WITHOUT A BACKUP.**
>
> **RULE #2: SEE RULE #1.**

Today you need to refactor `/home/project/`. Your boss is standing directly behind you, sipping from a mug that says _World's Most Backed-Up Boss_, and he is not leaving until he has seen a backup. A complete one. "Hidden files too," he says, tapping the sign. "_Especially_ the hidden ones."

Create the backup inside your live terminal, then click **Evaluate Environment** to grade your work.

# Instructions

1. Copy `/home/project/` (i.e. `project/` in `/home`) to a new sibling directory `/home/project.bak/`.
2. `/home/project.bak/` must contain everything that is in `/home/project/`: every file and every subdirectory, at any depth, with the exact same names and contents. That includes:
   - hidden files and hidden directories (names starting with `.`, like `.gitignore`, `.config/.token`, and `src/.cache/results.txt`),
   - names with spaces and parentheses (like `Q3 report/budget (do not open).csv`),
   - empty files (like `src/__init__.py` and `logs/.keep`).
3. `/home/project.bak/` must be a copy of `project/`, not contain one: you want `/home/project.bak/README.md`, **not** `/home/project.bak/project/README.md`.
4. Leave `/home/project/` and all sibling files (`coffee-order.txt`, `lessons-learned.txt`, `sticky note.txt`) completely untouched.

> **Note:** `/home/project.bak/` does not exist yet.

# Verification Checklist

Before clicking **Evaluate Environment**, compare the original and backup:

- `ls -la /home/project /home/project.bak`
- `diff -rq /home/project /home/project.bak`
