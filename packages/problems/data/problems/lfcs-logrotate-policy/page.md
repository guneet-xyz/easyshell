# Problem Statement

The **`payments-api`** service writes logs to **`/var/log/payments-api/api.log`** and **`/var/log/payments-api/worker.log`** without rotation. Author a valid `logrotate` policy and execute an initial forced rotation.

# Requirements

- Create **`/etc/logrotate.d/payments-api`** owned by **`root:root`** with mode **`0644`**, passing logrotate validation, targeting **`/var/log/payments-api/*.log`** with all of these directives:
  - `daily`, `rotate 14`, `compress`, `delaycompress`, `missingok`, `notifempty`, and `create 0640 payments adm`
- Execute a forced rotation so:
  - **`api.log`** and **`worker.log`** rotate to non-empty, uncompressed **`api.log.1`** and **`worker.log.1`** (due to `delaycompress`).
  - Fresh, empty **`/var/log/payments-api/api.log`** and **`/var/log/payments-api/worker.log`** are created owned by **`payments:adm`** with mode **`0640`**.
