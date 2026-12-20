# Problem Statement

Normalize whitespace in `notes.md` in place by stripping trailing spaces/tabs and collapsing consecutive blank lines.

# Requirements

- Remove all trailing spaces and tabs from every line in `notes.md`.
- Treat lines that become empty (including lines that originally contained only spaces or tabs) as blank lines, and collapse every run of two or more consecutive blank lines into a **single** blank line—including at the start or end of the file.
- Preserve leading indentation, internal whitespace, single blank lines, and the final trailing newline.
- Edit `notes.md` **in place** and leave it as the only file in the directory.

# Example

Input (`·` = space, `→` = tab):

```
#·Retro··
→
··

-·Done···
```

Output:

```
# Retro

- Done
```
