# Problem Statement

Analyze overnight syslog archives at **`/var/log/incidents/app.log`** and **`/var/log/incidents/auth.log`** and write a structured post-mortem JSON summary to **`/srv/triage/summary.json`**.

# Requirements

- Create a valid JSON object at **`/srv/triage/summary.json`** with these exact four keys and types:
  - **`top_error_service`** (string): service name (without `[PID]:`) logging the highest number of `ERROR` lines in `/var/log/incidents/app.log`.
  - **`error_count`** (integer): exact count of `ERROR` lines logged by `top_error_service`.
  - **`failed_ssh_users`** (array of strings): deduplicated, alphabetically sorted (`LC_ALL=C`) usernames from `Failed password` entries in `/var/log/incidents/auth.log` (including `invalid user <user>` entries; excluding `Accepted` logins).
  - **`oom_pid`** (integer): PID killed by the Linux OOM killer in `/var/log/incidents/app.log`.
