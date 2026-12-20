# Problem Statement

Take a GNU `tar` snapshot-based **Level-0 (full)** backup of **`/srv/docs`**, apply staged changes with **`/usr/local/bin/apply-doc-changes.sh`**, take a **Level-1 (incremental)** backup using the same snapshot file, and verify disaster recovery by restoring both into **`/srv/restored/docs`**.

# Requirements

- **Before** running `/usr/local/bin/apply-doc-changes.sh`, create Level-0 gzip archive **`/srv/backups/docs-full.tar.gz`** of `/srv/docs` using GNU `tar` incremental snapshot file **`/srv/backups/docs.snar`**.
- Execute **`/usr/local/bin/apply-doc-changes.sh`** (modifies existing files, adds new files, and deletes `/srv/docs/guides/deprecated.md`).
- Create Level-1 gzip archive **`/srv/backups/docs-inc.tar.gz`** of `/srv/docs` reusing the **same** `/srv/backups/docs.snar` snapshot (unchanged files such as `guides/deploy.md` must not be re-archived).
- Restore `docs-full.tar.gz` then `docs-inc.tar.gz` in incremental-extract mode into **`/srv/restored/docs`** so it matches `/srv/docs` identically, including deletion of `/srv/restored/docs/guides/deprecated.md`.
