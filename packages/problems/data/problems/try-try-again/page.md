# Problem Statement

To save money, your boss moved the Twitter clone's beloved **fortune cookie** feature to a free-tier server. You know the kind: it falls asleep when nobody's looking, and the first few requests after a nap get a grumpy `503 Service Unavailable` while it rubs its eyes and looks for its glasses.

The fortune appears on every user's home page, so you have to fetch it no matter how grumpy the server is. Worse, the `503` error bodies are disguised to look a lot like fortunes themselves!

Keep asking until the server actually answers with HTTP `200`, and save the real fortune to `/home/fortune.txt`.

# Instructions

1. Send `GET` requests to `http://localhost:4000/fortune` until one of them succeeds with HTTP status `200`.
2. The server fails the first few requests with status `503` before waking up. Once it returns `200`, it stays awake and keeps returning `200`.
3. Save **only** the body of the successful `200` response to `/home/fortune.txt`. Do not include anything from the failed `503` responses.

> **Note:** The bodies of the failed `503` responses look a lot like fortunes (they even start with `Your fortune:`). Decide by the HTTP status code, not by inspecting the response body.

# Example

If the requests go like this:

```
HTTP/1.1 503 Service Unavailable

Your fortune: a 503 is in your future.
```

```
HTTP/1.1 200 OK

A bug you fixed today will come back on Friday at 4:59 p.m.
```

then `/home/fortune.txt` should contain:

```
A bug you fixed today will come back on Friday at 4:59 p.m.
```
