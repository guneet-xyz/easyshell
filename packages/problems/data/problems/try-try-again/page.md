# Problem Statement

Retry requests to an unreliable local HTTP endpoint until it returns status `200`, then print its response body.

# Requirements

- Send `GET` requests to `http://api:4000/fortune` until a response returns HTTP status `200` (it may return `503` up to 5 times before succeeding, or succeed immediately; no delay between retries is needed).
- Determine success strictly by HTTP status code—failed response bodies may resemble valid fortunes.
- Print **only** the body of the `200` response, omitting all output from failed responses.
