# Problem Statement

In namespace **`triage`**, multi-container Deployment **`order-processor`** (`proxy` and `worker` containers) is failing because the `worker` container crashes on startup due to ConfigMap **`processor-cfg`**. Diagnose the `worker` logs, fix the configuration, and roll the Deployment so both containers recover.

# Requirements

- Inspect the `worker` container logs in namespace **`triage`** to confirm the startup configuration error.
- Update ConfigMap **`processor-cfg`** in **`triage`** so **`QUEUE_MODE`** is set to **`active`**.
- Restart Deployment **`order-processor`** in **`triage`** so a fresh Pod loads the updated ConfigMap values (`envFrom` values are not reloaded automatically).
- Confirm the active Pod has both **`proxy`** and **`worker`** `Running` and `Ready` (`2/2`), and that **`worker`** logs contain **`WORKER_READY mode=active`** with no `ERROR:` entries.
