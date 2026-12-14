# Problem Statement

Melon Usk (yes, _that_ Melon Usk, whose hot take you fetched earlier) has been posting on your Twitter clone all night. He bought the moon. He declared gravity optional. He announced he's firing everyone whose name isn't Melon.

At 6:47 a.m., Legal calls. They haven't slept. They speak very slowly and very calmly:

> "Delete. Every. Post. By Melon Usk. **Only** his. If you delete anything else, we're suing _you_."

There's no admin panel, but the API has a `DELETE` endpoint (it requires no authentication at all; security is scheduled for next sprint). Once you're done, Legal's own endpoint checks the live server state and, if everything is in order, issues a clearance certificate.

Careful: Melon has a fan club (`Melon Usk Fan Club`), a parody account (`melon usk`), and impersonators (`Not Melon Usk`, `Melon`), plus other users who merely mention him in their post content.

# Instructions

1. `GET http://localhost:4000/posts` returns all posts as a JSON array:

   ```json
   [
     {
       "id": 101,
       "author": "Grandma",
       "content": "Has anyone seen Melon Usk's mother?"
     },
     {
       "id": 108,
       "author": "Melon Usk",
       "content": "Just bought the moon. Renaming it to X."
     }
   ]
   ```

2. Delete **every** post whose `author` is **exactly** `Melon Usk` (case-sensitive) by sending `DELETE http://localhost:4000/posts/<id>` for each of them.
3. Do **not** delete any other post—authors like `Melon Usk Fan Club`, `melon usk`, `Not Melon Usk`, and `Melon` are innocent, and so are posts that merely mention Melon Usk in their content.
4. Check `GET http://localhost:4000/legal/clearance` in your terminal to confirm `"cleared": true` before clicking **Verify** (the grader inspects `/posts` and `/legal/clearance` directly).

> **Note:** The server remembers what you deleted, and deleted posts can't be restored (you can reset the container if you accidentally delete an innocent post).
