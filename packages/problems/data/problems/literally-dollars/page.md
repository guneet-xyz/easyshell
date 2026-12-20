# Problem Statement

Write the literal shell script below into `pay-day.sh` in the current directory without expanding variables, command substitutions, or escape sequences.

# Requirements

- Create or overwrite `pay-day.sh` in the current directory with **exact byte-for-byte contents** (6 lines, each ending with a newline):

```sh
#!/bin/sh
# pay-day.sh: pays whoever runs it. What could possibly go wrong?
echo "Paying $USER on $(date +%A)..."
echo "Signed off by: `whoami`"
printf 'Amount: $1,000,000\nStatus: "definitely pending"\n'
echo "Grandma's cut: \$5 (she insisted)"
```

- Preserve every `$`, backtick, backslash, quote, and space verbatim.
- Leave all other files untouched (execute permissions are not required).
