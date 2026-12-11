# Problem Statement

An overnight production incident left two syslog archives for post-mortem triage:

- `/var/log/incidents/app.log` — application and kernel logs across multiple services.
- `/var/log/incidents/auth.log` — OpenSSH authentication events.

Use standard Linux CLI tools (`awk`, `grep`, `sed`, `sort`, `uniq`, `jq`) to analyze both logs and produce a clean JSON incident report at `/srv/triage/summary.json`. Make all changes directly inside the live container, then click **Evaluate Environment** to grade your work.

# Requirements

Create valid JSON at `/srv/triage/summary.json` containing an object with these exact four fields and types:

1. **`top_error_service`** (string):
   - The service name (without `[PID]:`) in `/var/log/incidents/app.log` that logged the highest number of `ERROR` lines.
2. **`error_count`** (integer):
   - The exact count of `ERROR` lines logged by `top_error_service` in `/var/log/incidents/app.log`.
3. **`failed_ssh_users`** (sorted, deduplicated array of strings):
   - Every unique username from `Failed password` lines in `/var/log/incidents/auth.log`, sorted alphabetically (`LC_ALL=C`).
   - Handle both `Failed password for <user> from ...` and `Failed password for invalid user <user> from ...` entries.
   - Exclude successful logins (`Accepted ...`).
4. **`oom_pid`** (integer):
   - The PID killed by the Linux OOM killer in `/var/log/incidents/app.log` (`Out of memory: Killed process <PID> ...`).

Expected schema:

```json
{
  "top_error_service": "<service-name>",
  "error_count": 0,
  "failed_ssh_users": ["<user1>", "<user2>"],
  "oom_pid": 0
}
```

# Verification Checklist

Before evaluating, you can verify your setup interactively:

- `jq . /srv/triage/summary.json`
- `grep ' ERROR ' /var/log/incidents/app.log`
- `grep 'Killed process' /var/log/incidents/app.log`
- `grep 'Failed password' /var/log/incidents/auth.log`
