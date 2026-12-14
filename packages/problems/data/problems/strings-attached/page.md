# Problem Statement

Melon Usk got banned from your Twitter clone (again), and your boss wants him unbanned before he tweets about it on a _competitor's_ site. Easy: log in to the admin tool and click the button.

Small problem: you don't remember the admin password. You never wrote it down. You didn't put it in a password manager. You did something much worse: you **hard-coded it** into the admin tool, compiled it, and deleted the source code "to keep things tidy".

All you have left is the compiled program, `/home/app.bin`. Opening it in a text editor shows mostly gibberish, but compiled programs keep their text (error messages, file paths, and embarrassing hard-coded secrets) as plain ASCII runs between the machine code. Somewhere in there is a string that starts with `PASSWORD=`.

Recover the password in your live terminal, then click **Evaluate Environment** to grade your work.

# Instructions

1. Inspect `/home/app.bin` as a binary file containing printable ASCII strings (like `strings` extracts).
2. Find the single string that **starts** with `PASSWORD=`. Ignore decoys where `PASSWORD` or `PASSWORD=` appears after the first character (such as `OLD_PASSWORD=...`, `BACKUP_OLD_PASSWORD=...`, `PASSWORD_HINT=...`, or `error: set PASSWORD=...`).
3. Strip the leading `PASSWORD=` prefix and keep **everything** after that first `=`—the password itself contains `=` characters!
4. Save only the password (on a single line) to `/home/password.txt` (i.e. `password.txt` in `/home`).
5. Leave `/home/app.bin` untouched.

# Verification Checklist

Before clicking **Evaluate Environment**, inspect your recovered password:

- `cat /home/password.txt`
