# Problem Statement

You have a CSV file at `/home/clients.csv` containing a list of potential clients, each with an `id`, `email`, and `name`. Your friend has written an emailing script that needs all the email addresses as a JSON array. Convert the `email` column from the CSV into a JSON array and save it to `/home/emails.json`.

Run your command in the live terminal, then click **Evaluate Environment** to grade your work.

# Instructions

1. Read `/home/clients.csv` (comma-separated, with header row `id,email,name`).
2. Extract all email addresses from the second column (`email`), skipping the header row and preserving the original row order.
3. Save the emails as a valid JSON array of strings to `/home/emails.json` (i.e. `emails.json` in `/home`).
4. Leave `/home/clients.csv` untouched.

# Example

For a CSV starting with:

```csv
id,email,name
1,alice@example.com,Alice
2,bob@example.com,Bob
```

`/home/emails.json` should contain:

```json
["alice@example.com", "bob@example.com"]
```

# Verification Checklist

Before clicking **Evaluate Environment**, inspect your output file:

- `cat /home/emails.json`
- `jq -e 'type == "array" and length == 12' /home/emails.json`
