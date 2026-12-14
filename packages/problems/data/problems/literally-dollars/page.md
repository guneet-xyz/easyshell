# Problem Statement

Your startup has 14 employees, 0 customers and a payroll process that is, technically, a shell script. Your boss wants a fresh copy of `/home/pay-day.sh`, and since you never leave the terminal, you'll write it from the terminal.

You've tried this before—the botched copy is still sitting in `/home/pay-day.sh` right now. Last time, the shell "helpfully" expanded everything on the way in: `$USER` became `root`, `$(date +%A)` became `Thursday` forever, `$1,000,000` became `,000,000` (which the bank did not appreciate), and Grandma's `\$5` cut lost its backslash. She noticed. She always notices.

This time, the dollars stay dollars. Replace `/home/pay-day.sh` cleanly inside your live terminal, then click **Evaluate Environment** to grade your work.

# Instructions

1. Overwrite `/home/pay-day.sh` (i.e. `pay-day.sh` in `/home`) with **exact** content:

   ```sh
   #!/bin/sh
   # pay-day.sh: pays whoever runs it. What could possibly go wrong?
   echo "Paying $USER on $(date +%A)..."
   echo "Signed off by: `whoami`"
   printf 'Amount: $1,000,000\nStatus: "definitely pending"\n'
   echo "Grandma's cut: \$5 (she insisted)"
   ```

2. The file must match byte-for-byte: every `$`, backtick, backslash, quote, and space stays exactly as shown, with 6 lines and a trailing newline.
3. Replace the old botched `/home/pay-day.sh` completely (do not append).
4. Leave `/home/notes.txt` and `/home/timesheet.csv` untouched.

> **Note:** You don't need to make `pay-day.sh` executable, and please don't run it. It pays whoever runs it.

# Verification Checklist

Before clicking **Evaluate Environment**, inspect `/home/pay-day.sh` right in the terminal:

- `cat /home/pay-day.sh`
- `wc -l /home/pay-day.sh`
