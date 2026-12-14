# Problem Statement

Your smart kitchen is controlled entirely by shell scripts. Your friends call this "a cry for help". You call it "automation".

Every morning goes the same way. `boil-water.sh` boils the water—except when the kettle isn't feeling it. Then `brew-coffee.sh` makes the coffee. The coffee machine must **never** run on cold water. That's how the Incident of Last Tuesday happened, and nobody in the household is allowed to talk about it.

If anything goes wrong at any point, you're not going to fight your appliances before caffeine. You give up and order takeout.

Inside `/home/mornings/`, four mornings are waiting (`01-monday`, `02-tuesday`, `03-wednesday`, `04-thursday`), each with its own `boil-water.sh` and `brew-coffee.sh`. Run your morning command chain for every day in your live terminal, save each morning's full output to `result.txt` inside that morning's folder, and click **Evaluate Environment**.

# Instructions

For **each** of the four folders in `/home/mornings/` (`01-monday`, `02-tuesday`, `03-wednesday`, `04-thursday`):

1. Run `boil-water.sh`.
2. Run `brew-coffee.sh` **only if** `boil-water.sh` succeeded (exit status `0`).
3. If `boil-water.sh` failed **or** `brew-coffee.sh` failed, print exact text:

   ```
   Ordering takeout 🍜
   ```

4. If both succeeded, do **not** print the takeout line.
5. Save the combined output of the entire morning routine into `result.txt` inside that morning's folder (e.g. `/home/mornings/01-monday/result.txt`, ..., `/home/mornings/04-thursday/result.txt`).
6. Leave every `boil-water.sh` and `brew-coffee.sh` script untouched.

> **Tip:** To redirect the output of an entire `&&` / `||` chain into one file, group it with `{ cmd1 && cmd2 || fallback; } > result.txt` (notice the space after `{` and the semicolon before `}`).

# Verification Checklist

Before clicking **Evaluate Environment**, inspect all four mornings interactively:

- `head -n 10 /home/mornings/*/result.txt`
