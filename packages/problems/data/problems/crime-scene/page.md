# Problem Statement

Extract every `FATAL` line in `app.log` along with the two lines preceding each match.

# Requirements

- Match any line in `app.log` containing the exact uppercase substring `FATAL` anywhere on the line (case-sensitive; ignore lowercase `fatal`).
- For each matching line, print up to 2 preceding lines followed by the matching line itself, verbatim and in file order.
- Never print any line twice; merge overlapping or adjacent contexts into one contiguous group.
- Print `--` on its own line between non-adjacent groups only (no leading or trailing `--`).

# Example

Output when two matches are separated by non-matching lines:

```
2026-11-14 02:59:20 WARN [db] pool at 10/10
2026-11-14 02:59:31 ERROR [db] connection timeout
2026-11-14 02:59:32 FATAL [db] pool exhausted
--
2026-11-14 03:00:02 INFO [auth] user login
2026-11-14 03:00:15 WARN [feed] heap 61/64 MiB
2026-11-14 03:00:16 FATAL [feed] out of memory
```
