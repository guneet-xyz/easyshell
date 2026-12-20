# Problem Statement

Tally the occurrences of each HTTP status code in `access.log` and print the summary sorted by status code.

# Requirements

- Read `access.log`, where each space-separated line has the HTTP status code in field 9 (immediately after the quoted request line):
  ```
  203.0.113.7 - - [14/Nov/2026:09:12:45 +0000] "GET /api/feed HTTP/1.1" 200 5123 87
  ```
- Count only field 9 (ignore three-digit numbers in paths, byte sizes, or response times).
- Print one line per status code present as `<status> <count>`, sorted in ascending numeric order by status code.

# Example

Output:

```
200 3
404 1
500 1
```
