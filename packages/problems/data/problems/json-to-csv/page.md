# Problem Statement

Convert the user records in `users.json` into a properly escaped CSV table.

# Requirements

- Read `users.json`, a JSON array of user objects containing at least `id` (integer), `name` (string), and `email` (string) in any key order; ignore all other fields.
- Print a CSV with columns `id`, `name`, `email` in input order, beginning with the quoted header `"id","name","email"`.
- Format every row with comma-separated fields and no extra spaces: leave numbers unquoted, wrap every string in double quotes, and escape any internal `"` as `""`.

# Example

Output:

```csv
"id","name","email"
12,"Smith, Jane","jane@example.com"
13,"Dwayne ""The Rock"" Johnson","rock@example.com"
```
