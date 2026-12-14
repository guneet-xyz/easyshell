# Problem Statement

The intern is lovely. The intern is enthusiastic. The intern's editor also leaves trailing spaces and tabs at the end of every line, and their keyboard has an Enter key that sticks, so their notes in `/home/notes.md` look like they were written by someone falling down a staircase.

Code review has become 90% `nit: whitespace` comments. The boss has started calling it "the whitespace situation". Something must be done.

Channelling your inner Marie Kondo, you hold up each stray space in `/home/notes.md` and ask: does it spark joy? It does not. Thank it for its service, and let it go.

Run your command in the live terminal, then click **Evaluate Environment** to grade your work.

# Instructions

Tidy up `/home/notes.md` **in place**, following these rules:

1. Remove all trailing spaces and tabs from the end of every line.
2. A **blank line** is a line that is empty after rule 1. Lines that only contained spaces and/or tabs count as blank too.
3. Replace every run of two or more consecutive blank lines with a **single** blank line. This also applies at the very start and the very end of the file: a run there is shrunk to one blank line, not removed completely.
4. Leave everything else alone: indentation at the start of a line (spaces or tabs), spaces and tabs in the middle of a line, and single blank lines all stay exactly as they are.
5. `/home/notes.md` ends with a newline, and it should still end with one afterwards.
6. Leave `/home/README.md` untouched, and do not leave any temporary or extra files behind in `/home`.

# Example

In this `/home/notes.md`, `·` stands for a space and `→` for a tab:

```
#·Retro··
→
··

-·Nothing·caught·fire···
```

After tidying up, it should look like this:

```
# Retro

- Nothing caught fire
```

# Verification Checklist

Before clicking **Evaluate Environment**, inspect `/home/notes.md` and `/home`:

- `cat -A /home/notes.md`
- `ls -la /home` (only `notes.md` and untouched `README.md`)
