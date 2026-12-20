# Problem Statement

Chain `./boil-water.sh` and `./brew-coffee.sh` using exit statuses, falling back to a message if either step fails.

# Requirements

- Run `./boil-water.sh` first.
- Run `./brew-coffee.sh` **only** if `./boil-water.sh` exits with status `0`.
- If either script exits with a non-zero status, print the exact fallback line:
  ```
  Ordering takeout 🍜
  ```
- If both scripts succeed, do not print the fallback line.
- Allow all output from executed scripts to pass through to standard output unchanged.
