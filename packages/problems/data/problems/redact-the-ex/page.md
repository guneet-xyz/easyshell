# Problem Statement

Replace every occurrence of `Kevin` with `[REDACTED]` in `speech.txt` in place.

# Requirements

- Replace **every** exact, case-sensitive occurrence of `Kevin` in `speech.txt` with `[REDACTED]`, including multiple matches per line and substrings within larger words (`Kevin's` → `[REDACTED]'s`, `#TeamKevin` → `#Team[REDACTED]`).
- Edit `speech.txt` **in place**, preserving all other text unchanged.
- Leave `speech.txt` as the only file in the directory (remove any temporary files).

# Example

Input:

```
Kevin and Sam worked together. Kevin's notes are ready.
```

Output:

```
[REDACTED] and Sam worked together. [REDACTED]'s notes are ready.
```
