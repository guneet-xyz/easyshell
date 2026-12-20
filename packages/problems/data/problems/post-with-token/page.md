# Problem Statement

Create a new post on the local API using the bearer token stored in `token.txt` and print the resulting post ID.

# Requirements

- Read the bearer token from `token.txt` in the current directory.
- Send **exactly one** `POST` request to `http://api:4000/new-post` with:
  - Header: `Authorization: Bearer <token>`
  - JSON body containing a non-empty `content` string, e.g.:
    ```json
    { "content": "Easyshell is a great platform" }
    ```
- Parse the JSON response (`status`, `message`, `post_id`) and print only the `post_id` value.
