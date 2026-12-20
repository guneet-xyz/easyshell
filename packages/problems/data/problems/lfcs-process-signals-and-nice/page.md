# Problem Statement

Two background workers are active on this host: **`/usr/local/bin/runaway-worker`** must be shut down gracefully, while **`/usr/local/bin/batch-worker`** must stay running at lower CPU scheduling priority. Update both processes and record the live result.

# Requirements

- Gracefully terminate **`/usr/local/bin/runaway-worker`** using **`SIGTERM`** (do **not** use `SIGKILL`) so its shutdown handler completes and no `runaway-worker` process remains.
- Keep the existing single **`/usr/local/bin/batch-worker`** process running without restarting it, and change its `nice` value to **`10`**.
- Write **`/srv/ops/process-report.txt`** containing the running `batch-worker` PID and updated nice value as exact lines:
  - `PID=<batch-worker-pid>`
  - `NICE=10`
