# Problem Statement

You know Grandma, legendary keeper of the secret cookie recipe. Meet **Grandpa**. At 82, Grandpa decided that "the cloud" was a fad and that he would host the family treasure map himself, on a web server he wrote in a weekend.

He protected it with **HTTP Basic Authentication**, which he describes as "military grade". Then, so he wouldn't forget the password, he saved the credentials in `/home/creds.txt`. Security!

The whole family has been trying to get in since Thanksgiving. Grandpa says whoever opens the vault first gets to keep the treasure (and has to fix his printer). Let's go.

# Instructions

1. `/home/creds.txt` contains the credentials on a single line in the form `username:password`, followed by a newline. The newline is not part of the credentials (and leave `/home/creds.txt` untouched).
2. Only the **first** `:` separates the username from the password. Both the username and password may contain spaces, and the password itself contains `:` and special characters.
3. Send a `GET` request to `http://localhost:4000/vault`, authenticating with HTTP Basic auth using those credentials.
4. If the credentials are right, the vault responds with:

   ```json
   {
     "treasure": "Under the third garden gnome from the left",
     "message": "Welcome, family member. Don't tell your cousins."
   }
   ```

   Without valid credentials, it answers with status `401` and `"treasure": null`.

5. Save **only** the value of the `treasure` field (without quotes) to `/home/treasure.txt`.

# Example

For the response above, `/home/treasure.txt` should contain:

```
Under the third garden gnome from the left
```
