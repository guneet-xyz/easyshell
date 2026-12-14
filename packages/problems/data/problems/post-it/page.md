# Problem Statement

Good job on fetching the most recent post! Now, let's publish a post of our own on your Twitter clone running at `http://localhost:4000`.

# Instructions

1. Send a `POST` request to `http://localhost:4000/new-post`.
2. Send the following JSON object as the request body:

   ```json
   {
     "content": "Easyshell is a great platform",
     "author": "Alice"
   }
   ```

3. When the request succeeds, the server responds with JSON like:

   ```json
   {
     "status": "success",
     "message": "Post created successfully",
     "post_id": 101
   }
   ```

4. You can confirm your post was saved on the live server by checking `GET http://localhost:4000/most-recent-post` before clicking **Verify**.
