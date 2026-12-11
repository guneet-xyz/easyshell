# Problem Statement

Your team maintains `/srv/service-repo` on the `release/v2` branch. Two issues need to be addressed before deployment:

1. The `hotfix/auth` branch contains a critical security fix commit **plus** an unrelated experimental commit that must **not** ship in `release/v2`.
2. A local `.env` secrets file was accidentally tracked in Git on `release/v2`. It must be removed from Git tracking and ignored going forward while **remaining intact on disk** for the local service.

Complete all steps directly inside the live container, then click **Evaluate Environment** to grade your work.

# Requirements

1. **Cherry-pick only the security fix onto `release/v2`**:
   - Stay on branch `release/v2` and inspect `git log --oneline hotfix/auth`.
   - Cherry-pick **only** the security fix commit (`security: enforce strict token validation`) onto `release/v2`.
   - Do **not** merge `hotfix/auth` and do **not** bring over the experimental commit (`experimental.flag` must not exist and `feature.txt` must remain `stable-v2`).
2. **Untrack `.env` while keeping it on disk**:
   - Remove `.env` from the Git index with `git rm --cached .env`.
   - Keep `/srv/service-repo/.env` on disk with its original contents intact (`API_SECRET=prod-secret-7482` and `DB_HOST=127.0.0.1`).
3. **Ignore `.env` in `.gitignore`**:
   - Append `.env` to `/srv/service-repo/.gitignore` (preserving existing rules such as `*.log`).
4. **Commit cleanly on `release/v2`**:
   - Commit the `.env` untracking and `.gitignore` update on `release/v2` so `git status --porcelain` is empty.

# Verification Checklist

Before evaluating, you can verify your setup interactively:

- `cd /srv/service-repo && git branch --show-current && git status`
- `git log --oneline -n 5`
- `cat /srv/service-repo/auth.sh`
- `git ls-files .env` (should print nothing)
- `cat /srv/service-repo/.env && cat /srv/service-repo/.gitignore`
- `git check-ignore -v .env`
