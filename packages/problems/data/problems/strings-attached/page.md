# Problem Statement

Extract the hard-coded password from the binary file `app.bin`.

# Requirements

- Scan `app.bin` for printable ASCII character runs delimited by non-printable bytes.
- Locate the single printable string that **starts** with `PASSWORD=` (ignore decoy strings where `PASSWORD=` is preceded by other printable characters, such as `OLD_PASSWORD=...`).
- Print **only** the value after `PASSWORD=` on a single line, preserving all printable characters including any additional `=`.

# Example

If printable runs include `OLD_PASSWORD=old` and `PASSWORD=hunter2`, output:

```
hunter2
```
