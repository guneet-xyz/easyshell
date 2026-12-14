# Problem Statement

The backend developer of your Twitter clone is painfully shy. They named the new release, and they're very proud of the codename, but they refuse to put it anywhere anyone might _see_ it. Not in the changelog, not in the response body, not in Slack.

Instead, they whispered it into an HTTP **response header** called `X-Secret-Codename`, on the home page at `http://localhost:4000/`. Then they put several look-alike `X-Secret-...` headers next to it, "for plausible deniability".

Your boss wants the codename for the launch party banner. Eavesdrop on the server and save the codename to `/home/codename.txt`.

# Instructions

1. Send a `GET` (or `HEAD`) request to `http://localhost:4000/`.
2. Find the response header named **exactly** `X-Secret-Codename` (header names are case-insensitive, so it may also appear as `x-secret-codename`).
3. Save **only** its value to `/home/codename.txt`: no header name, no leading colon or space, and no trailing carriage return (`\r`).

> **Note:** The response includes decoy headers with similar names (like `X-Secret-Codename-Old`, `X-Secret-Codename-Backup`, and `X-Not-Secret-Codename`), and the real codename contains both spaces and a colon.

# Example

If the server responds with:

```
HTTP/1.1 200 OK
X-Secret-Codename: Bluebird
X-Secret-Snack: Cold pizza
Content-Type: text/plain; charset=utf-8
```

then `/home/codename.txt` should contain:

```
Bluebird
```
