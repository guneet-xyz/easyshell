# Problem Statement

Determine the busiest UTC hour of the day (`00`–`23`) across all requests in `access.log`.

# Requirements

- Read `access.log`, where field 4 holds the UTC timestamp `[DD/Mon/YYYY:HH:MM:SS` (note that IPv6 client addresses in field 1 also contain colons):
  ```
  2001:db8::1 - - [14/Nov/2026:21:05:33 +0000] "GET /api/feed HTTP/1.1" 200 5123 87
  ```
- Aggregate requests by hour `00`–`23` across all dates in the log.
- Print `<HH> <count>` for the hour with the most requests, always zero-padding the hour to two digits (e.g., `07 42`).
- If multiple hours tie for the maximum count, print the earliest hour (`09` before `18`).
