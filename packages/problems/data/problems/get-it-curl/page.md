# Problem Statement

Fetch the most recent post from the local API and print its content.

# Requirements

- Send a `GET` request to `http://api:4000/most-recent-post`.
- Parse the JSON response (which contains `id`, `content`, and `author` fields) and print only the `content` string value, without surrounding quotes.

# Example

Response:

```json
{
  "id": 1,
  "content": "The weather is great today!",
  "author": "Alice"
}
```

Output:

```
The weather is great today!
```
