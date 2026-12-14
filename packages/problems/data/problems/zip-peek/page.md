# Problem Statement

Production is down, and the intern has good news: "Don't worry, I made a backup!" It's `/home/backup.zip`, and it definitely, _definitely_ contains last night's database dump.

The intern also swore that the coffee machine was "basically a server" and that `rm -rf` stands for "remove really fast files". So before you restore production from this thing, you'd like to know what's actually inside.

There's a catch: the last time someone unzipped a mystery archive on this server, it sprayed files all over `/home` and overwrote `notes.txt`, `README.txt`, and `.passwords.txt`. You are **not** unzipping anything. You're just going to **peek**.

Inspect the archive in your live terminal, then click **Evaluate Environment** to grade your work.

# Instructions

1. List the paths of all regular **files** stored inside `/home/backup.zip`, one per line, exactly as stored in the archive (for example `dump/users.sql`).
2. **Exclude directories.** Zip archives can include explicit directory entries (paths ending with `/`, like `dump/` and `old backups/`); leave those out.
3. Include every file inside the archive: hidden files (like `.passwords.txt`), 0-byte empty files (like `dump/.gitkeep`), and paths containing spaces (like `Vacation Photos/IMG 0042.txt`).
4. Sort the paths in standard byte order (the way `sort` sorts them: uppercase letters before lowercase ones).
5. Save the sorted file list to `/home/contents.txt` (i.e. `contents.txt` in `/home`).
6. **Do not extract anything** and leave `/home/backup.zip`, `/home/notes.txt`, `/home/README.txt`, and `/home/.passwords.txt` untouched.

# Verification Checklist

Before clicking **Evaluate Environment**, inspect your output:

- `cat /home/contents.txt`
- `ls -la /home`
