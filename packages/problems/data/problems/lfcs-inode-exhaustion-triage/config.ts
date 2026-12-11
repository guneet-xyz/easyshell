import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "lfcs-inode-exhaustion-triage"

const config: ProblemConfig = {
  id: 129,
  slug: SLUG,
  title: "Inode Exhaustion Triage & Safe Cleanup",
  description:
    "Locate the directory flooded with 1,500 stale *.tmp files under /var/spool, safely delete only the *.tmp files while preserving all *.msg files, and record the cleanup summary in /srv/storage/inode-report.txt.",
  difficulty: "easy",
  runtime: "linux-container",
  terminal_mode: "pty",
  grading_mode: "live_verify",
  resource_limits: {
    memory_mb: 256,
    cpus: 0.5,
    network_mode: "none",
    timeout_ms: 60_000,
  },
  tags: ["lfcs", "storage", "inodes", "find", "du", "cleanup"],
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `set -e
find /var/spool/mailqueue -type f -name '*.tmp' -delete
remaining=$(find /var/spool/mailqueue -type f | wc -l)
mkdir -p /srv/storage
cat <<EOF > /srv/storage/inode-report.txt
DIRECTORY=/var/spool/mailqueue
REMAINING_FILES=\${remaining}
EOF`,
    },
    {
      testcase: "all",
      pass: true,
      input: `set -e
find /var/spool/mailqueue -type f -name '*.tmp' -exec rm -f {} +
count=$(find /var/spool/mailqueue -type f -name '*.msg' | wc -l)
printf 'DIRECTORY=/var/spool/mailqueue\nREMAINING_FILES=%s\n' "$count" > /srv/storage/inode-report.txt`,
    },
    {
      // Trap: only removes top-level *.tmp files, missing incoming/ and retry/ subdirectories
      testcase: "all",
      pass: false,
      input: `set -e
rm -f /var/spool/mailqueue/*.tmp
printf 'DIRECTORY=/var/spool/mailqueue\nREMAINING_FILES=12\n' > /srv/storage/inode-report.txt`,
    },
    {
      // Trap: wipes everything inside /var/spool/mailqueue, destroying critical *.msg files
      testcase: "all",
      pass: false,
      input: `set -e
rm -rf /var/spool/mailqueue/*
printf 'DIRECTORY=/var/spool/mailqueue\nREMAINING_FILES=0\n' > /srv/storage/inode-report.txt`,
    },
    {
      // Trap: removes *.tmp properly but forgets to write /srv/storage/inode-report.txt
      testcase: "all",
      pass: false,
      input: `set -e
find /var/spool/mailqueue -type f -name '*.tmp' -delete`,
    },
  ],
}

export default config
