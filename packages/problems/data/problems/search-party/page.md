# Problem Statement

Your Twitter clone at `localhost:4000` finally has **search**! The backend dev shipped it at 4:59 p.m. on a Friday, so naturally you're the one testing it.

Your boss wants to know how many posts match the query in `/home/query.txt`. You try pasting the query straight into the URL, and `curl` rejects the spaces. You replace spaces with `%20`, and suddenly `&` starts a brand new query parameter, `+` turns into a space, `#` gets swallowed as a URL fragment, and `%` breaks percent-decoding!

URLs, it turns out, have strong opinions about `&`, `#`, `+`, `%`, `=`, spaces, and UTF-8 emoji. Time to **URL-encode** your query properly and save the matching post count to `/home/count.txt`.

# Instructions

1. Read the search query from `/home/query.txt` (leaving `/home/query.txt` untouched). The file contains a single line followed by a newline; the newline is not part of the query.
2. Send a `GET` request to `http://localhost:4000/search` with the query in the `q` query parameter, **URL-encoded** so the server receives the exact string from `/home/query.txt`.
3. The server responds with JSON like:

   ```json
   {
     "query": "rock & roll",
     "count": 2,
     "results": [
       {
         "id": 1,
         "author": "The Strokes",
         "content": "rock & roll will never die"
       },
       {
         "id": 2,
         "author": "Grandma",
         "content": "I danced to rock & roll in 1957."
       }
     ]
   }
   ```

4. Save **only** the integer value of the `count` field to `/home/count.txt`.

> **Note:** The server echoes what it decoded in the `query` field, which is handy for checking your encoding interactively in the terminal.

# Example

For the response above, `/home/count.txt` should contain:

```
2
```
