# Problem Statement

An application worker pool running under the `appworkers` group needs higher open file descriptor limits while capping maximum processes and disabling core dumps for the `appuser` service account. Configure PAM resource limits cleanly using a drop-in file under `/etc/security/limits.d/`.

Complete all configuration directly inside the live container, then click **Evaluate Environment** to grade your work.

# Requirements

1. **Create group `appworkers` and user `appuser`**:
   - Create local group `appworkers`.
   - Create local user `appuser` with `/bin/bash`, a home directory, and `appworkers` as a supplementary group.
2. **Create `/etc/security/limits.d/app-limits.conf`**:
   - Owned by `root:root` with standard permissions (`0644`).
   - Configure the following four resource limit entries with clean 4-column `limits.conf` syntax and **no duplicate or conflicting entries**:
     - `@appworkers` `soft` `nofile` `4096`
     - `@appworkers` `hard` `nofile` `8192`
     - `@appworkers` `hard` `nproc` `256`
     - `appuser` `hard` `core` `0`
3. **Verify live PAM enforcement**:
   - Confirm that a fresh login session for `appuser` (`su -l appuser`) receives `ulimit -Sn` = `4096`, `ulimit -Hn` = `8192`, `ulimit -Hu` = `256`, and `ulimit -Hc` = `0`.

# Verification Checklist

Before evaluating, you can verify your setup interactively:

- `getent group appworkers && id appuser`
- `cat /etc/security/limits.d/app-limits.conf`
- `su -l appuser -c 'ulimit -Sn; ulimit -Hn; ulimit -Hu; ulimit -Hc'`
