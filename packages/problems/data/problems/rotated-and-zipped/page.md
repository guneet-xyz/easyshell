# Problem Statement

Count the total number of HTTP `404` responses across the current and log-rotated `access.log*` files.

# Requirements

- Inspect all present log files in the current directory: `access.log` (which may be empty), optional plain-text `access.log.1`, and optional gzip-compressed files `access.log.2.gz`, `access.log.3.gz`, etc.
- Every log line uses the space-separated access log format where field 9 is the HTTP status code:
  ```
  203.0.113.7 - - [12/Nov/2026:03:05:33 +0000] "GET /wp-admin HTTP/1.1" 404 1234 12
  ```
- Count only lines where field 9 is `404` (ignore `404` in paths, byte sizes, or response times).
- Print only the integer total across all present log files.
