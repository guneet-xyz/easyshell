# Problem Statement

Fetch the home endpoint of the local API and extract the value of the `X-Secret-Codename` response header.

# Requirements

- Send a `GET` or `HEAD` request to `http://api:4000/`.
- Locate the exact response header `X-Secret-Codename` (case-insensitive header name; ignore similarly named headers such as `X-Secret-Codename-Old` or `X-Not-Secret-Codename`).
- Print **only** its value, preserving internal spaces and colons, with no header name, leading space, or trailing carriage return (`\r`).

# Example

For header `X-Secret-Codename: Bluebird`, output:

```
Bluebird
```
