# Problem Statement

"Auth service is down AGAIN - users can't log in. We need all warning/error logs from the authentication service ASAP!" screams your manager. The `/home/services.log` file contains newline-delimited JSON entries (one JSON object per line, not wrapped in an array) like:

```json
{"timestamp":"2025-05-16T13:20:45Z","service":"authentication","level":"error","info":"JWT validation failed: expired token"}
{"timestamp":"2025-05-16T13:21:02Z","service":"database","level":"info","info":{"query":"SELECT * FROM users","duration":"45ms"}}
{"timestamp":"2025-05-16T13:21:15Z","service":"authentication","level":"warning","info":{"message":"Rate limit exceeded","ip":"203.0.113.42"}}
```

# Instructions

1. Filter logs in `/home/services.log` to keep only entries from the `authentication` service.
2. Keep only entries whose `level` is `warning` or `error`.
3. Preserve each matching entry's original JSON structure and line order, outputting one compact JSON object per line (NDJSON).
4. Save the filtered logs to `/home/errors.log`, leaving `/home/services.log` untouched.

# Example

For the three entries above, `/home/errors.log` should contain:

```json
{"timestamp":"2025-05-16T13:20:45Z","service":"authentication","level":"error","info":"JWT validation failed: expired token"}
{"timestamp":"2025-05-16T13:21:15Z","service":"authentication","level":"warning","info":{"message":"Rate limit exceeded","ip":"203.0.113.42"}}
```
