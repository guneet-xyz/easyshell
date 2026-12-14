# Problem Statement

Your friend just leveled up their emailing script—it now talks to a database! But there's a catch: the script needs the client data as a list of JSON objects, not just emails. That means you need to convert each row from `/home/clients.csv` into a JSON object with `id`, `email`, and `name` fields, wrap them all up in a JSON array, and save it to `/home/clients.json`. Time to upgrade your shell game!

Run your command in the live terminal, then click **Evaluate Environment** to grade your work.

# Instructions

1. Read `/home/clients.csv` (comma-separated, with header row `id,email,name`).
2. For each data row (skipping the header), create a JSON object with three keys:
   - `id`: integer **number** (not a string),
   - `email`: string,
   - `name`: string.
3. Preserve the original row order from `/home/clients.csv` and save the JSON array of objects to `/home/clients.json` (i.e. `clients.json` in `/home`).
4. Leave `/home/clients.csv` untouched.

# Example

For a CSV starting with:

```csv
id,email,name
1,alice@example.com,Alice
2,bob@example.com,Bob
```

`/home/clients.json` should contain:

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

# Verification Checklist

Before clicking **Evaluate Environment**, inspect your output file:

- `cat /home/clients.json`
- `jq -e 'type == "array" and length == 12 and (.[0].id | type == "number")' /home/clients.json`
