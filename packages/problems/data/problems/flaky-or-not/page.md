# Problem Statement

You've stumbled upon a wildly unreliable shell script at `/home/flaky.sh`. The first several times you run it, it complains loudly and exits with different non-zero error codes (`1`, `2`, `42`, `127`...). Eventually—if you keep retrying—it stabilizes, exits with status `0`, and prints a secret token to standard output (along with a debug note on standard error).

Instead of smashing the Up arrow manually and hoping for the best, write a shell retry loop right in your live terminal to keep running `./flaky.sh` until it succeeds, capture **only** the clean stdout token into `/home/result.txt`, and then click **Evaluate Environment** to grade your work.

# Instructions

1. Run `/home/flaky.sh` repeatedly in a shell loop (`until` or `while`) until it exits with status `0`.
2. On each attempt, overwrite `/home/result.txt` with stdout (`> result.txt`) and discard stderr (`2>/dev/null`) so that when `./flaky.sh` finally succeeds, `/home/result.txt` contains **only** the final stdout token—no output from earlier failed attempts and no stderr `DEBUG` line.
3. Leave `/home/flaky.sh` completely untouched.

# Verification Checklist

Before clicking **Evaluate Environment**, inspect `/home/result.txt` right in the terminal:

- `cat /home/result.txt`
- `wc -l /home/result.txt`
