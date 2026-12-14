# Problem Statement

Remember that last task where you made a `POST` request to your Twitter clone? You sent data with an `author` key but didn't bother using proper authorization. Well, your boss wasn't thrilled about your laissez-faire approach to security. Now, you've been tasked with doing it the right way — using bearer tokens. After some heated feedback (a.k.a. yelling), the backend engineer updated the API to require bearer tokens for all requests.

The bearer token for authorization is provided in `/home/token.txt` (yes, excellent security!). Authenticate with that token and publish the required post to the live server.

# Instructions

1. Read the bearer token from `/home/token.txt` (leaving `/home/token.txt` untouched).
2. Send a `POST` request to `http://localhost:4000/new-post`.
3. Include the bearer token in the `Authorization` header using the format:

   ```
   Authorization: Bearer <token>
   ```

4. Send the following JSON request body:

   ```json
   {
     "content": "Easyshell is a great platform"
   }
   ```

5. When the request succeeds, the server creates the post under author `easyshell-user` and responds with `201 Created`:

   ```json
   {
     "status": "success",
     "message": "Post created successfully",
     "post_id": 1235
   }
   ```

6. You can verify the live server state with an authenticated `GET http://localhost:4000/most-recent-post` before clicking **Verify**.
