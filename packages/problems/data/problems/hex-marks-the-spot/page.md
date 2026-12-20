# Problem Statement

Decode the plain hexadecimal data in `map.hex` back into text and print it verbatim.

# Requirements

- Read `map.hex`, which contains raw hexadecimal digits (two hex characters per byte, lowercase or uppercase, with no `0x` prefixes or offsets).
- Ignore wrapping line breaks in `map.hex` (lines are at most 60 hex digits and never split a byte); actual newlines within the message are encoded as `0a`.
- Print the decoded text verbatim to standard output.

# Example

Input (`map.hex`):

```
57616c6b2031302070616365732e0a
```

Output:

```
Walk 10 paces.
```
