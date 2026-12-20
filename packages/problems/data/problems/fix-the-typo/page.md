# Problem Statement

Update an existing post on the local API via `PUT` using the post data in `fix.json` and the bearer token in `token.txt`.

# Requirements

- Read `fix.json` (which contains `id` and `content`) and the bearer token from `token.txt`.
- Send a `PUT` request to `http://api:4000/posts/<id>` with:
  - Header: `Authorization: Bearer <token>`
  - Valid JSON request body `{"content": ...}` preserving the exact `content` from `fix.json` (including quotes, backslashes, tabs, newlines, and emoji).
- Leave all other posts on the server untouched.

# Notes

- Grading verifies the live API server state directly to confirm only the target post was updated with the exact content.
