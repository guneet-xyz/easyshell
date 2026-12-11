import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "lfcs-incremental-tar-backup"

const config: ProblemConfig = {
  id: 132,
  slug: SLUG,
  title: "Incremental Tar Backups & Ordered Restore",
  description:
    "Create a GNU tar Level-0 backup of /srv/docs using a .snar snapshot, apply staged document changes, create a Level-1 incremental backup, and restore both archives in order into /srv/restored/docs so deleted files are cleanly removed.",
  difficulty: "medium",
  runtime: "linux-container",
  terminal_mode: "pty",
  grading_mode: "live_verify",
  resource_limits: {
    memory_mb: 256,
    cpus: 0.5,
    network_mode: "none",
    timeout_ms: 60_000,
  },
  tags: ["lfcs", "storage", "tar", "backup", "incremental", "restore"],
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      // Pass 1: -C /srv/docs . layout with --listed-incremental
      testcase: "all",
      pass: true,
      input: `set -e
mkdir -p /srv/backups /srv/restored/docs
tar --listed-incremental=/srv/backups/docs.snar -czf /srv/backups/docs-full.tar.gz -C /srv/docs .
/usr/local/bin/apply-doc-changes.sh
tar --listed-incremental=/srv/backups/docs.snar -czf /srv/backups/docs-inc.tar.gz -C /srv/docs .
tar --listed-incremental=/dev/null -xzf /srv/backups/docs-full.tar.gz -C /srv/restored/docs
tar --listed-incremental=/dev/null -xzf /srv/backups/docs-inc.tar.gz -C /srv/restored/docs`,
    },
    {
      // Pass 2: -C /srv docs layout with short -g flag
      testcase: "all",
      pass: true,
      input: `set -e
mkdir -p /srv/backups /srv/restored
tar -g /srv/backups/docs.snar -czf /srv/backups/docs-full.tar.gz -C /srv docs
/usr/local/bin/apply-doc-changes.sh
tar -g /srv/backups/docs.snar -czf /srv/backups/docs-inc.tar.gz -C /srv docs
rm -rf /srv/restored/docs
tar -g /dev/null -xzf /srv/backups/docs-full.tar.gz -C /srv/restored
tar -g /dev/null -xzf /srv/backups/docs-inc.tar.gz -C /srv/restored`,
    },
    {
      // Trap 1: Restores without --listed-incremental=/dev/null (leaves deleted deprecated.md behind)
      testcase: "all",
      pass: false,
      input: `set -e
mkdir -p /srv/backups /srv/restored/docs
tar --listed-incremental=/srv/backups/docs.snar -czf /srv/backups/docs-full.tar.gz -C /srv/docs .
/usr/local/bin/apply-doc-changes.sh
tar --listed-incremental=/srv/backups/docs.snar -czf /srv/backups/docs-inc.tar.gz -C /srv/docs .
tar -xzf /srv/backups/docs-full.tar.gz -C /srv/restored/docs
tar -xzf /srv/backups/docs-inc.tar.gz -C /srv/restored/docs`,
    },
    {
      // Trap 2: Deletes docs.snar before Level-1 (turns Level-1 into a second full backup)
      testcase: "all",
      pass: false,
      input: `set -e
mkdir -p /srv/backups /srv/restored/docs
tar --listed-incremental=/srv/backups/docs.snar -czf /srv/backups/docs-full.tar.gz -C /srv/docs .
/usr/local/bin/apply-doc-changes.sh
rm -f /srv/backups/docs.snar
tar --listed-incremental=/srv/backups/docs.snar -czf /srv/backups/docs-inc.tar.gz -C /srv/docs .
tar --listed-incremental=/dev/null -xzf /srv/backups/docs-full.tar.gz -C /srv/restored/docs
tar --listed-incremental=/dev/null -xzf /srv/backups/docs-inc.tar.gz -C /srv/restored/docs`,
    },
    {
      // Trap 3: Applies staged changes BEFORE taking the Level-0 backup
      testcase: "all",
      pass: false,
      input: `set -e
mkdir -p /srv/backups /srv/restored/docs
/usr/local/bin/apply-doc-changes.sh
tar --listed-incremental=/srv/backups/docs.snar -czf /srv/backups/docs-full.tar.gz -C /srv/docs .
tar --listed-incremental=/srv/backups/docs.snar -czf /srv/backups/docs-inc.tar.gz -C /srv/docs .
tar --listed-incremental=/dev/null -xzf /srv/backups/docs-full.tar.gz -C /srv/restored/docs
tar --listed-incremental=/dev/null -xzf /srv/backups/docs-inc.tar.gz -C /srv/restored/docs`,
    },
  ],
}

export default config
