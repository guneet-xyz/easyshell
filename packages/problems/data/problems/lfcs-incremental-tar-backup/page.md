# Problem Statement

Full backups of large documentation trees waste storage and time when only a handful of files change daily. GNU `tar` supports snapshot-based incremental backups (`--listed-incremental` / `-g`) that track file modifications, additions, and deletions across backup levels.

Your task is to take a **Level-0 (full)** backup of `/srv/docs`, run the staged update script `/usr/local/bin/apply-doc-changes.sh`, take a **Level-1 (incremental)** backup using the same snapshot file, and verify disaster recovery by restoring **both** archives in order into `/srv/restored/docs`.

Complete all steps directly inside the live container, then click **Evaluate Environment** to grade your work.

# Requirements

1. **Create a Level-0 full incremental backup**:
   - Archive `/srv/docs` into `/srv/backups/docs-full.tar.gz` using GNU `tar` with snapshot file `/srv/backups/docs.snar` (`--listed-incremental=/srv/backups/docs.snar`).
   - Run this **before** executing `/usr/local/bin/apply-doc-changes.sh`.
2. **Apply the staged documentation changes**:
   - Execute `/usr/local/bin/apply-doc-changes.sh`. This updates existing files, adds a new file, leaves one file untouched, and deletes `/srv/docs/guides/deprecated.md`.
3. **Create a Level-1 incremental backup**:
   - Archive `/srv/docs` into `/srv/backups/docs-inc.tar.gz` reusing the **same** snapshot file `/srv/backups/docs.snar` (do not delete or reset `.snar`).
   - Unchanged files (such as `guides/deploy.md`) should not be re-archived in Level-1.
4. **Restore both archives in order into `/srv/restored/docs`**:
   - Extract `/srv/backups/docs-full.tar.gz` first and `/srv/backups/docs-inc.tar.gz` second using `--listed-incremental=/dev/null` (or `-g /dev/null`) so GNU `tar` replays file deletions cleanly.
   - The final contents of `/srv/restored/docs` must match `/srv/docs` identically (including the removal of `/srv/restored/docs/guides/deprecated.md`).

# Verification Checklist

Before evaluating, you can verify your work interactively:

- `tar -tzf /srv/backups/docs-full.tar.gz`
- `tar -tzf /srv/backups/docs-inc.tar.gz` (confirm unchanged `guides/deploy.md` is omitted)
- `diff -ru /srv/docs /srv/restored/docs` (should produce no output and exit `0`)
- `test ! -e /srv/restored/docs/guides/deprecated.md && echo "deleted file removed"`
