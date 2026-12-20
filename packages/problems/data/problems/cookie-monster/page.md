# Problem Statement

Log in to the local API to obtain a session cookie, fetch the protected dashboard, and print its welcome message.

# Requirements

- Read `login.txt`, where line 1 is `username` and line 2 is `password` (the password may contain spaces, `&`, `=`, `+`, and `%`).
- Send a form-encoded `POST` request to `http://api:4000/login` with fields `username` and `password` and capture the `session` cookie from `Set-Cookie`.
- Send a `GET` request to `http://api:4000/dashboard` with that cookie.
- Parse the JSON response (`welcome`, `message`) and print **only** the `welcome` string value, without quotes.
