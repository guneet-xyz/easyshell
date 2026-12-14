# Problem Statement

Remember when your friend's emailing script needed `clients.csv` as JSON, and you converted it (twice)? Karma has noticed.

Your Twitter clone at `localhost:4000` now has a beautiful JSON API, and you are very proud of it. Brenda from Finance is not. Brenda would like the user list "as a normal spreadsheet, like a normal person", and she would like it by lunch. She does not want to hear the word "endpoint" ever again.

You have the users exported in `/home/users.json`:

```json
[
  {
    "id": 12,
    "name": "Usk, Melon",
    "email": "melon@chirp.dev",
    "plan": "ultra-mega"
  },
  {
    "id": 13,
    "name": "Dwayne \"The Rock\" Johnson",
    "email": "therock@chirp.dev",
    "plan": "pro"
  }
]
```

Melon Usk's name has a comma in it, because of course it does. Somebody's name has double quotes in it. Brenda's spreadsheet program must not choke on either.

Run your command in the live terminal, then click **Evaluate Environment** to grade your work.

# Instructions

1. `/home/users.json` is a JSON array of user objects. Every user has an `id` (a whole number), a `name` and an `email` (strings), plus extra fields in any key order. Ignore the extra fields.
2. Convert the data into a CSV with three columns, in this order: `id`, `name`, `email`, and save it to `/home/users.csv` (i.e. `users.csv` in `/home`).
3. The first line is the header. Then include one line per user, preserving the exact order from `/home/users.json`.
4. Format every line like `jq`'s `@csv` does:
   - fields are separated by commas, with no spaces;
   - numbers are printed unquoted;
   - strings are wrapped in double quotes, and every `"` inside a string is doubled (`""`).
5. The header follows the same rule: `"id","name","email"`.
6. Leave `/home/users.json` untouched.

# Example

For the `users.json` above, `/home/users.csv` should contain:

```csv
"id","name","email"
12,"Usk, Melon","melon@chirp.dev"
13,"Dwayne ""The Rock"" Johnson","therock@chirp.dev"
```

> **Note:** the commas inside the quotes are safe: a spreadsheet keeps `Usk, Melon` in one cell. Brenda will never know how close she came to chaos.

# Verification Checklist

Before clicking **Evaluate Environment**, inspect your output file:

- `cat /home/users.csv`
- `wc -l /home/users.csv`
