# Problem Statement

Convert the client records in `clients.csv` into a formatted JSON array of objects.

# Requirements

- Read `clients.csv` in the current directory, skipping its header row.
- Convert each data row into a JSON object with keys in exact order: `id` (integer), `email` (string), and `name` (string), trimming surrounding whitespace from each field.
- Print the resulting pretty-printed JSON array (two-space indentation) to standard output.

# Example

```json
[
  {
    "id": 1,
    "email": "alice@example.com",
    "name": "Alice"
  },
  {
    "id": 2,
    "email": "bob@example.com",
    "name": "Bob"
  }
]
```
