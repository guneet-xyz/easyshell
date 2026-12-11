# Problem Statement

In `/srv/repo`, an attempt to merge `feature/metrics` into `main` stopped with merge conflicts in both `config.env` and `app.sh`. You must resolve both conflicts while keeping **both** the cache feature from `main` and the metrics feature from `feature/metrics`, complete the merge commit on `main`, and cut an annotated release tag `v1.0.0`.

Complete all steps directly inside the live container, then click **Evaluate Environment** to grade your work.

# Requirements

1. **Resolve `config.env` cleanly**:
   - Keep both features so `config.env` contains `APP_NAME=inventory`, `LOG_LEVEL=info`, `CACHE_TTL=300`, and `METRICS_ENABLED=true`.
   - Ensure zero Git conflict markers (`<<<<<<<`, `=======`, `>>>>>>>`) remain.
2. **Resolve `app.sh` cleanly**:
   - Keep both startup log lines (`Starting inventory service`, `Cache layer initialized`, and `Metrics exporter enabled`).
   - Ensure `app.sh` contains zero conflict markers and passes `bash -n /srv/repo/app.sh`.
3. **Complete the merge commit on `main`**:
   - Stage the resolved files and finish the merge commit on branch `main` (leaving a clean working tree and a true 2-parent merge commit integrating `feature/metrics`).
4. **Create annotated tag `v1.0.0`**:
   - Create an **annotated** Git tag (`git tag -a v1.0.0 -m "..."`) pointing to the completed merge commit on `main` (do not create a lightweight tag).

# Verification Checklist

Before evaluating, you can verify your setup interactively:

- `cd /srv/repo && git status`
- `bash -n /srv/repo/app.sh && cat /srv/repo/config.env`
- `git log --oneline --graph -n 4`
- `git cat-file -t refs/tags/v1.0.0` (must print `tag`)
- `git show --stat v1.0.0`
