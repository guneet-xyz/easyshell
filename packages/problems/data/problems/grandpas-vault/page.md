# Problem Statement

Authenticate against `http://api:4000/vault` using HTTP Basic Authentication credentials from `creds.txt` and print the returned treasure string.

# Requirements

- Read `creds.txt` (single line `username:password`, excluding its trailing newline). Split on the **first** `:` only—the password may contain `:`, spaces, and special characters.
- Send a `GET` request to `http://api:4000/vault` with HTTP Basic Authentication using those credentials.
- Parse the JSON response (`treasure`, `message`) and print **only** the `treasure` string value, without quotes.

# Example

For response `{"treasure": "Under the third gnome", "message": "Welcome"}`, output:

```
Under the third gnome
```
