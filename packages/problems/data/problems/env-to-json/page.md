# Problem Statement

Convert the key-value entries in the hidden file `.env` into a pretty-printed JSON object.

# Requirements

- Read `.env` in the current directory, skipping blank lines and lines starting with `#` (`#` elsewhere remains part of the value).
- Parse each `KEY=value` line by splitting on the **first** `=` only (keys are unique and never contain `=`, while values may contain `=`).
- Preserve every value verbatim as a JSON string—do not strip quotes or spaces, keep empty values as `""`, and do not coerce numbers or booleans.
- Print a single pretty-printed JSON object (two-space indentation) preserving file key order.

# Example

Input (`.env`):

```sh
# Config
PORT=4000
URL=postgres://db:5432/app?sslmode=require
```

Output:

```json
{
  "PORT": "4000",
  "URL": "postgres://db:5432/app?sslmode=require"
}
```
