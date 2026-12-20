# Problem Statement

Count how many messages each user sent in `messages.json` and output the tally as a sorted JSON object.

# Requirements

- Read `messages.json`, a JSON array of objects containing `user`, `text`, and `ts` fields.
- Count messages per exact `user` string (e.g., `Dave` and `Dave_Backup` are distinct).
- Print a single pretty-printed JSON object (two-space indentation, one key per line) mapping each user to their integer message count, with keys sorted in ascending ASCII order.
- If the input array is empty (`[]`), print `{}`.

# Example

Input (`messages.json`):

```json
[
  { "user": "Zoe", "text": "hi", "ts": "2026-11-10T19:00:01Z" },
  { "user": "Dave", "text": "hey", "ts": "2026-11-10T19:00:04Z" },
  { "user": "Dave", "text": "ping", "ts": "2026-11-10T19:00:05Z" }
]
```

Output:

```json
{
  "Dave": 2,
  "Zoe": 1
}
```
