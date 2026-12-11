# Problem Statement

Two background worker processes are running on this server:

- `/usr/local/bin/runaway-worker`: a misbehaving worker that must be shut down cleanly.
- `/usr/local/bin/batch-worker`: an active background job that must remain running, but at a lower CPU scheduling priority so it does not compete with interactive workloads.

Inspect the live process table, gracefully terminate `runaway-worker`, adjust the scheduling priority (`nice` value) of `batch-worker`, and record the result in `/srv/ops/process-report.txt`. Make all changes directly inside the live container, then click **Evaluate Environment** to grade your work.

# Requirements

1. **Gracefully terminate `/usr/local/bin/runaway-worker`**:
   - Send `SIGTERM` (`kill -TERM` or `kill -15` or `pkill -TERM`) to `/usr/local/bin/runaway-worker` so its shutdown handler runs cleanly.
   - Do **not** use `SIGKILL` (`kill -9`).
   - Confirm no `runaway-worker` process remains running.
2. **Keep `/usr/local/bin/batch-worker` running and renice it to `10`**:
   - Leave `/usr/local/bin/batch-worker` running without restarting or killing it.
   - Change its nice value from `0` to `10` using `renice`.
3. **Write `/srv/ops/process-report.txt`**:
   - Record the running `batch-worker` PID and its updated nice value in `/srv/ops/process-report.txt` using exact `KEY=VALUE` lines:

     ```text
     PID=<batch-worker-pid>
     NICE=10
     ```

# Verification Checklist

Before evaluating, you can verify your setup interactively:

- `ps -eo pid,ni,stat,args | grep -E 'runaway-worker|batch-worker'`
- `cat /srv/ops/process-report.txt`
