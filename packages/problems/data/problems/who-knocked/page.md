# Problem Statement

Count the number of unique client IP addresses recorded in `access.log`.

# Requirements

- Read `access.log` in the current directory. Each space-separated line follows the format:
  ```
  <ip> - - [DD/Mon/YYYY:HH:MM:SS +0000] "<METHOD> <PATH> <PROTO>" <STATUS> <BYTES> <MS>
  ```
- Client IP addresses (field 1) may be IPv4 or IPv6 (e.g., `2001:db8::1`) and are compared by exact text match.
- Print only the integer count of unique IP addresses.

# Example

Input (`access.log`):

```
203.0.113.7 - - [13/Nov/2026:23:41:07 +0000] "GET / HTTP/1.1" 200 5123 87
203.0.113.7 - - [13/Nov/2026:23:42:30 +0000] "POST /api/posts HTTP/1.1" 201 1530 64
2001:db8::1 - - [13/Nov/2026:23:45:12 +0000] "GET /api/trending HTTP/1.1" 200 9811 45
```

Output:

```
2
```
