# Problem Statement

Your friend group has a group chat. Your friend group also has a problem: **Dave**.

Everyone agrees that Dave talks the most. Dave agrees that Dave is "basically a monk". This has been going on for three weeks, has produced roughly four hundred messages (mostly Dave's), and has now escalated to Dave typing "show me the DATA" in all caps.

Fine. You exported the chat to `/home/messages.json`. Time to show Dave the data.

Each message looks like this:

```json
{
  "user": "Dave",
  "text": "jq is just a fancy grep",
  "ts": "2026-11-10T19:05:01Z"
}
```

Run your command in the live terminal, then click **Evaluate Environment** to grade your work.

# Instructions

1. Read the chat export at `/home/messages.json` (a JSON array of message objects, each with `user`, `text`, and `ts` fields).
2. Count how many messages each `user` sent. Users are compared by their exact name: `Dave` and `Dave_Backup` are two different users, no matter what anyone suspects.
3. Save a single JSON object mapping each user to their integer message count to `/home/counts.json` (i.e. `counts.json` in `/home`).
4. Sort the object keys alphabetically, the way `jq` sorts keys (`jq -S` or `group_by(.user)`).
5. Leave `/home/messages.json` untouched.

# Example

For this `messages.json`:

```json
[
  {
    "user": "Zoe",
    "text": "dave talks the most",
    "ts": "2026-11-10T19:00:01Z"
  },
  { "user": "Dave", "text": "lol no", "ts": "2026-11-10T19:00:04Z" },
  { "user": "Dave", "text": "absolutely not", "ts": "2026-11-10T19:00:05Z" }
]
```

`/home/counts.json` should contain:

```json
{
  "Dave": 2,
  "Zoe": 1
}
```

Case closed. Dave will dispute it anyway.

# Verification Checklist

Before clicking **Evaluate Environment**, inspect your output file:

- `cat /home/counts.json`
- `jq -e 'type == "object"' /home/counts.json`
