# Problem Statement

Query the local health endpoint and print only its HTTP status code.

# Requirements

- Send a `GET` or `HEAD` request to `http://api:4000/health`.
- Print **only** the 3-digit HTTP status code from the response line (e.g., `200`, `503`), with no headers or body.
- Read the status code from the HTTP response itself rather than parsing numbers out of the HTML body.

# Example

For an `HTTP/1.1 503 Service Unavailable` response, output:

```
503
```
