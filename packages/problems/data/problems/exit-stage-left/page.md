# Problem Statement

Read a release verdict from `verdict.txt`, print the corresponding status message, and terminate with the required exit code.

# Requirements

- Read the single-line file `verdict.txt` in the current directory.
- If the line is **exactly** `ship it` (case-sensitive, no extra characters before or after), print `🚀 shipping` and exit with status `0`.
- For any other content (such as `SHIP IT`, `ship it later`, or `please don't ship it`), print `🛑 blocked` and exit with status `1`.
