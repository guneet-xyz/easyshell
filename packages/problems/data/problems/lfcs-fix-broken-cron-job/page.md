# Problem Statement

A scheduled reporting job at **`/etc/cron.d/report-sync`** (calling **`/usr/local/bin/report-sync.sh`**) stopped generating **`/var/spool/reports/latest.txt`** due to multiple migration defects. Repair the cron drop-in, script, environment `PATH`, and directory ownership, then run the job as **`reportbot`**.

# Requirements

- Fix **`/etc/cron.d/report-sync`**: owned by **`root:root`**, mode **`0644`**, Unix `LF` line endings, trailing newline, scheduling **`*/10 * * * * reportbot /usr/local/bin/report-sync.sh`**.
- Fix **`/usr/local/bin/report-sync.sh`**: convert `CRLF` to Unix `LF` line endings, make it executable by **`reportbot`**, ensure valid Bash syntax, and ensure **`fmt-report`** in **`/opt/reporting/bin`** resolves under cron's minimal `PATH` (in the script and/or cron drop-in).
- Ensure **`/var/spool/reports`** is owned and writable by **`reportbot`**.
- Execute **`/usr/local/bin/report-sync.sh`** as **`reportbot`** so **`/var/spool/reports/latest.txt`** is created owned by **`reportbot`** with synced output.
