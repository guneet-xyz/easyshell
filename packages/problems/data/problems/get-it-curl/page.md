# Problem Statement

Your Twitter clone's backend is a treasure trove of data. Fetch the most recent post from the API running at `http://localhost:4000` and save its content to `/home/post.txt`.

# Instructions

1. Fetch the most recent post from `http://localhost:4000/most-recent-post` using a `GET` request.
2. Extract **only** the `content` field as raw text (no JSON quotes, with any newlines properly decoded).
3. Save that content to `/home/post.txt`.

# Example

A sample response from the API looks like:

```json
{
  "id": 1,
  "content": "The weather is great today!",
  "author": "Alice"
}
```

For this post, `/home/post.txt` should contain:

```
The weather is great today!
```
