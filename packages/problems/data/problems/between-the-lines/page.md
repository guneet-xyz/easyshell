# Problem Statement

After the boss's lecture about keeping your API token in `token.txt` ("EXCELLENT security, truly"), you finally signed up for a password manager. Today you're switching to a different one, so you exported everything from the old one into `/home/vault.txt`.

The export is a sandwich. Your actual secrets are the filling, wrapped between `-----BEGIN SECRET-----` and `-----END SECRET-----` lines. The bread is pages of legal disclaimers, terms of service, and the occasional passive-aggressive reminder not to reuse passwords. (You reused passwords.)

You want the filling, not the bread.

Run your command in the live terminal, then click **Evaluate Environment** to grade your work.

# Instructions

1. A secret block in `/home/vault.txt` starts at a line that is **exactly** `-----BEGIN SECRET-----` and ends at the next line that is **exactly** `-----END SECRET-----`.
2. Extract every line inside the blocks, in file order, **without** the marker lines themselves, and save them to `/home/secrets.txt` (i.e. `secrets.txt` in `/home`).
3. There are several blocks; include the contents of all of them. Some blocks are empty, and lines inside a block (including blank lines and lines containing `-----`) must be preserved verbatim.
4. A line that merely mentions `BEGIN`, `END`, or `SECRET`—or has extra spaces or text on the line—is ordinary text, not a marker. Outside a block, it must not be extracted.
5. Blocks are never nested, every `BEGIN` line has a matching `END` line, and exact marker lines never appear inside a block.
6. Leave `/home/vault.txt` untouched.

# Example

For this `/home/vault.txt`:

```
PassVault Pro(TM) export file
-----BEGIN SECRET-----
email: hunter2
-----END SECRET-----
Please do not read this file aloud on a bus.
-----BEGIN SECRET-----
bank: 1234
-----END SECRET-----
```

`/home/secrets.txt` should contain:

```
email: hunter2
bank: 1234
```

# Verification Checklist

Before clicking **Evaluate Environment**, inspect your output file:

- `cat /home/secrets.txt`
- `wc -l /home/secrets.txt`
