# Problem Statement

Filter newline-delimited JSON entries in `services.log` to extract warnings and errors from the `authentication` service.

# Requirements

- Read `services.log` in the current directory, where each line is a standalone JSON object.
- Keep only entries where `service` is `"authentication"` and `level` is `"warning"` or `"error"`.
- Preserve all original fields and log order, printing each matching object as compact single-line JSON (one object per line).

# Example

Input (`services.log`):

```json
{"timestamp": "2025-05-16T13:20:45Z", "service": "authentication", "level": "error", "info": "JWT validation failed: expired token"}
{"timestamp": "2025-05-16T13:21:02Z", "service": "database", "level": "info", "info": {"query": "SELECT * FROM users", "duration": "45ms"}}
{"timestamp": "2025-05-16T13:21:15Z", "service": "authentication", "level": "warning", "info": {"message": "Rate limit exceeded", "ip": "203.0.113.42"}}
```

Output:

```json
{"timestamp":"2025-05-16T13:20:45Z","service":"authentication","level":"error","info":"JWT validation failed: expired token"}
{"timestamp":"2025-05-16T13:21:15Z","service":"authentication","level":"warning","info":{"message":"Rate limit exceeded","ip":"203.0.113.42"}}
```
