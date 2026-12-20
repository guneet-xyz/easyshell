# Problem Statement

Run a bounded parallel batch workload by deploying a `batch/v1` `Job` named **`batch-worker`** in namespace **`batch-ops`** that processes four independent work items with controlled concurrency and an execution deadline.

# Requirements

- Create namespace **`batch-ops`** and a `batch/v1` `Job` named **`batch-worker`**.
- Configure the Job spec with **`completions: 4`**, **`parallelism: 2`**, **`backoffLimit: 3`**, and **`activeDeadlineSeconds: 60`**.
- Use image **`busybox:1.36`** in the Pod template with a valid Job `restartPolicy` (`Never` or `OnFailure`).
- Each worker container must print **`work-done`** to stdout and exit with status `0`.
- All four Pods must finish cleanly with `status.succeeded == 4` and zero failed Pods.

# Environment

- Airgapped cluster with pre-loaded images (`busybox:1.36`, `nginx:1.27-alpine`, `alpine:3.21`): set **`imagePullPolicy: Never`** on every container.
