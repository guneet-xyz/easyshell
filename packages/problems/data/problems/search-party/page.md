# Problem Statement

URL-encode the search query in `query.txt`, send it to the local search endpoint, and print the result count.

# Requirements

- Read the single-line search query from `query.txt`, excluding its trailing newline (the query may contain spaces, `&`, `#`, `+`, `%`, `=`, and emoji).
- Send a `GET` request to `http://api:4000/search` with the properly URL-encoded query in parameter `q`.
- Parse the JSON response (`query`, `count`, `results`) and print **only** the integer `count` field.

# Example

For response `{"query": "rock & roll", "count": 2, "results": [...]}`, output:

```
2
```
