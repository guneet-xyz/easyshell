# Problem Statement

Find the 5 slowest HTTP requests in `access.log` and print their response times, methods, and paths.

# Requirements

- Read `access.log`, where the final space-separated field is the integer response time in milliseconds, field 6 begins with `"<METHOD>`, and field 7 is the request path (with any query string):
  ```
  203.0.113.7 - - [14/Nov/2026:11:05:33 +0000] "GET /api/feed?page=2 HTTP/1.1" 200 5123 4200
  ```
- Select the 5 requests with the largest numeric response times (or all requests if fewer than 5 exist), ordered slowest first.
- Preserve original log order when multiple requests have identical response times.
- Print each as `<ms> <METHOD> <PATH>` (no quote before the method; keep the query string intact).

# Example

Output line:

```
4200 GET /api/feed?page=2
```
