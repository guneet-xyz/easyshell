# Problem Statement

Extract all lines enclosed between `-----BEGIN SECRET-----` and `-----END SECRET-----` markers in `vault.txt`.

# Requirements

- Read `vault.txt` in the current directory.
- A secret block begins at a line equal to **exact** `-----BEGIN SECRET-----` and ends at the next line equal to **exact** `-----END SECRET-----` (blocks are never nested and every `BEGIN` has a matching `END`).
- Print every line inside all blocks in file order, excluding the marker lines themselves.
- Preserve lines inside blocks verbatim (including blank lines); ignore lines outside blocks even if they mention `BEGIN`, `END`, or `SECRET`.

# Example

Input (`vault.txt`):

```
Header text
-----BEGIN SECRET-----
email: hunter2
-----END SECRET-----
Footer text
```

Output:

```
email: hunter2
```
