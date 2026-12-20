# Problem Statement

Prepare **`/srv/service-repo`** on branch **`release/v2`** for deployment by selectively applying the auth security fix from **`hotfix/auth`** and untracking the accidentally committed **`.env`** file without deleting it from disk.

# Requirements

- Stay on branch **`release/v2`** and cherry-pick **only** the **`security: enforce strict token validation`** commit from **`hotfix/auth`**.
  - Do **not** merge `hotfix/auth` or include its experimental commit (`experimental.flag` must not exist and `feature.txt` must remain `stable-v2`).
- Stop Git from tracking **`.env`** while preserving `/srv/service-repo/.env` intact on disk (`API_SECRET=prod-secret-7482`, `DB_HOST=127.0.0.1`).
- Add **`.env`** to **`/srv/service-repo/.gitignore`** while preserving existing rules (`*.log`).
- Commit the `.env` untracking and `.gitignore` update on **`release/v2`**, leaving a clean working tree.
