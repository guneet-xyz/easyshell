# Problem Statement

Identify the single URL path responsible for the most `5xx` server errors in `access.log`.

# Requirements

- Read `access.log`, where field 7 is the request path (possibly with a `?query` string) and field 9 is the HTTP status code:
  ```
  203.0.113.7 - - [14/Nov/2026:10:05:33 +0000] "GET /api/feed?page=2 HTTP/1.1" 502 1234 2310
  ```
- Filter to requests with a status code from `500` through `599` (checking field 9 only; exclude `4xx` errors and matching byte sizes).
- Strip query strings starting at the first `?` (`/api/feed?page=2` → `/api/feed`) and aggregate across all HTTP methods.
- Print only the path with the highest error count (always unique).
