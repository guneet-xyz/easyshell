# Problem Statement

It's 11:58 p.m. You just announced your new job on your own Twitter clone—except you wrote `"jog"` instead of `"job"`.

Jog. **Jog.** You don't jog. You have never jogged. And your boss (the one who yelled at you about bearer tokens) follows you and checks his feed at exactly 6:00 a.m. every day.

There's no "edit" button in the web UI yet (that's on the roadmap, right after "dark mode" and "stop Melon Usk"). But the API supports replacing a post with a `PUT` request. Your corrected post is ready in `/home/fix.json`, and your trusty bearer token is waiting in `/home/token.txt`.

Fix it on the live server. Quietly.

# Instructions

1. `/home/fix.json` contains the `id` of your post and its corrected `content` (which includes quotes, newlines, tabs, backslashes, and emoji):

   ```json
   {
     "id": 1337,
     "content": "I love my new job!"
   }
   ```

2. Send a `PUT` request to `http://localhost:4000/posts/<id>`, with `<id>` replaced by the post's `id` from `/home/fix.json`.
3. Authenticate with the bearer token from `/home/token.txt` in the `Authorization` header:

   ```
   Authorization: Bearer <token>
   ```

4. The request body must be a valid JSON object whose `content` field matches the `content` in `/home/fix.json` **character-for-character** (preserving quotes, newlines, tabs, backslashes, and emoji).
5. Leave other posts on the server untouched, and leave `/home/fix.json` and `/home/token.txt` intact.
6. You can inspect the updated post at any time with `curl -s http://localhost:4000/posts/1337 | jq .` before clicking **Verify**.
