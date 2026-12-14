# Problem Statement

Every Friday, your CI pipeline runs five release checks sitting in `/home/checks/`:

- `01-lint.sh`
- `02-unit-tests.sh`
- `03-security-scan.sh`
- `04-build.sh`
- `05-smoke-test.sh`

The CI pipeline is very powerful and completely illiterate. It doesn't read stdout messages and it doesn't care about drama. It understands exactly one thing: each script's **exit status** (`$?`). `0` means `PASS`. **Any** non-zero number (`1`, `2`, `42`, ...) means `FAIL`.

Run all five checks from your live terminal, capture each script's exit code immediately, write the summary report to `/home/exit-codes.txt`, and click **Evaluate Environment** to grade your work.

# Instructions

1. Run each script in `/home/checks/*.sh` in alphabetical order (`01-lint.sh` through `05-smoke-test.sh`), silencing each script's own output (`>/dev/null 2>&1`).
2. Capture the script's **exit status** (`$?`) immediately after running it (before running any other command like `basename` that would overwrite `$?`).
3. Classify the exit status:
   - `0` → `PASS`
   - any non-zero exit code → `FAIL`
4. Write one line per script to `/home/exit-codes.txt` (i.e. `exit-codes.txt` in `/home`) in the exact format:

   ```
   <script-basename> <exit-code> <PASS|FAIL>
   ```

   For example:

   ```
   01-lint.sh 0 PASS
   02-unit-tests.sh 1 FAIL
   ```

5. Leave all five scripts in `/home/checks/` untouched.

# Verification Checklist

Before clicking **Evaluate Environment**, inspect your report right in the terminal:

- `cat /home/exit-codes.txt`
- `wc -l /home/exit-codes.txt`
