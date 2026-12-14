# Problem Statement

Something is wrong with your project inside `/home/project/`. Files keep appearing that have... nothing in them. `TODO.txt`: empty. `final.log`: empty. `untitled`, `untitled 1`, `untitled 2`: empty, empty, empty. They have names, they take up space in every listing, but there's nothing inside. Your project is **haunted**.

(The intern swears it wasn't them. The intern also has a shell history full of `touch` commands. We'll get back to that.)

Time for an exorcism. Banish every ghost inside `/home/project/`, but be careful: a file holding nothing but a single space or newline isn't a ghost. It's just very shy.

Perform the cleanup in your live terminal, then click **Evaluate Environment** to grade your work.

# Instructions

1. Delete every **empty** regular file (exactly 0 bytes) anywhere inside `/home/project/` (i.e. `project/` from `/home`), at any depth.
2. Include hidden empty files (names starting with `.`, like `.envrc` and `assets/.gitkeep`) and empty files inside hidden folders (like `.config/` and `.trash/`).
3. Leave every non-empty file untouched—even 1-byte files containing only a single space or newline (`boo.txt`, `invisible-ink.txt`, `scratch/newline.txt`), and even the decoy file named `empty.txt`.
4. Handle file and folder names containing spaces and parentheses cleanly.
5. **Do not delete any directories**, even the ones that end up empty after their ghost files are removed.

# Verification Checklist

Before clicking **Evaluate Environment**, inspect `/home/project/`:

- `find /home/project -type f -empty`
- `find /home/project -type f | wc -l`
