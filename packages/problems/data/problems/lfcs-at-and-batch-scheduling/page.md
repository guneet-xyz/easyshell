# Problem Statement

The one-off job scheduler **`atd.service`** is currently disabled, and the default `/etc/at.deny` file allows ordinary users (including `contractor`) to schedule deferred commands.

Enable and start **`atd.service`**, lock down `at` permissions using `/etc/at.allow` so only `root` and `opsadmin` can schedule jobs, and queue a one-off `at` job as **`opsadmin`** to run `/usr/local/bin/nightly-report`. Make all changes in the live VM, then click **Evaluate Environment**.

# Requirements

1. **Enable and start `atd.service`**:
   - Run `systemctl enable --now atd` so `atd.service` is both `active` and `enabled`.
2. **Restrict `at` access via `/etc/at.allow`**:
   - Create `/etc/at.allow` containing **only** `root` and `opsadmin` (one username per line).
   - Remove `/etc/at.deny` so there is no conflicting deny list.
   - Verify `contractor` is denied permission to run `atq`.
3. **Schedule a one-off job as `opsadmin`**:
   - Queue an `at` job owned by `opsadmin` (for example `now + 2 hours`) that invokes `/usr/local/bin/nightly-report`.

# Verification Checklist

Before evaluating, confirm `atd` status, access controls, and the queued job:

- `systemctl is-active atd && systemctl is-enabled atd`
- `cat /etc/at.allow && test ! -e /etc/at.deny`
- `su -s /bin/sh contractor -c atq` (expects permission denied)
- `atq` and `at -c <job_id> | tail -n 10`
