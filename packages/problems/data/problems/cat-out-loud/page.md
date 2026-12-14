# Problem Statement

In the shell, files are everywhere, and sometimes you just need to take a peek inside. Displaying a file's contents in the terminal is one of the most common things you'll do—whether you're checking logs, reading scripts, or inspecting notes.

Inside `/home`, you'll find a file named `notes.txt`. Read it in your live terminal with `cat`, save an exact transcript of its contents to `/home/transcript.txt`, and then click **Evaluate Environment** to grade your work.

# Instructions

1. Inspect `/home/notes.txt` in your terminal using `cat`.
2. Stream the exact contents of `/home/notes.txt` into `/home/transcript.txt` (i.e. `transcript.txt` in `/home`).
3. Ensure `/home/transcript.txt` matches `/home/notes.txt` byte-for-byte (preserving every line, blank line, and trailing newline).
4. Leave `/home/notes.txt` completely untouched.

# Verification Checklist

Before clicking **Evaluate Environment**, compare the two files interactively:

- `cat /home/transcript.txt`
- `diff -u /home/notes.txt /home/transcript.txt`
