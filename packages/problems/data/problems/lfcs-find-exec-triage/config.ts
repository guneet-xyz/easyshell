import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "lfcs-find-exec-triage"

const config: ProblemConfig = {
  id: 102,
  slug: SLUG,
  title: "Find & Exec Filesystem Triage",
  description:
    "Audit /srv/audit using find predicates for SUID files, oversized files, legacy-owned files, and stale logs, writing sorted reports and pruning expired logs.",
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
  tags: ["lfcs", "find", "permissions", "triage", "essential-commands"],
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `set -e
mkdir -p /srv/reports
find /srv/audit -type f -perm -4000 | sort > /srv/reports/suid.txt
find /srv/audit -type f -size +2M | sort > /srv/reports/large.txt
find /srv/audit -type f -user legacy | sort > /srv/reports/legacy.txt
find /srv/audit/logs -type f -name '*.log' -mtime +30 -exec rm -f {} +`,
    },
    {
      testcase: "all",
      pass: true,
      input: `set -e
mkdir -p /srv/reports
find /srv/audit -type f -perm /4000 | LC_ALL=C sort > /srv/reports/suid.txt
find /srv/audit -type f -size +2097152c | LC_ALL=C sort > /srv/reports/large.txt
find /srv/audit -type f -user legacy | LC_ALL=C sort > /srv/reports/legacy.txt
find /srv/audit/logs -type f -name '*.log' -mtime +30 -delete`,
    },
    {
      // Trap: used exact -perm 4000 instead of -perm -4000 (returns empty SUID list)
      testcase: "all",
      pass: false,
      input: `set -e
mkdir -p /srv/reports
find /srv/audit -type f -perm 4000 | sort > /srv/reports/suid.txt
find /srv/audit -type f -size +2M | sort > /srv/reports/large.txt
find /srv/audit -type f -user legacy | sort > /srv/reports/legacy.txt
find /srv/audit/logs -type f -name '*.log' -mtime +30 -exec rm -f {} +`,
    },
    {
      // Trap: deleted all old files under /srv/audit/logs without filtering for *.log (deletes README.txt)
      testcase: "all",
      pass: false,
      input: `set -e
mkdir -p /srv/reports
find /srv/audit -type f -perm -4000 | sort > /srv/reports/suid.txt
find /srv/audit -type f -size +2M | sort > /srv/reports/large.txt
find /srv/audit -type f -user legacy | sort > /srv/reports/legacy.txt
find /srv/audit/logs -type f -mtime +30 -delete`,
    },
    {
      // Trap: used -size 2M (exact match) instead of -size +2M
      testcase: "all",
      pass: false,
      input: `set -e
mkdir -p /srv/reports
find /srv/audit -type f -perm -4000 | sort > /srv/reports/suid.txt
find /srv/audit -type f -size 2M | sort > /srv/reports/large.txt
find /srv/audit -type f -user legacy | sort > /srv/reports/legacy.txt
find /srv/audit/logs -type f -name '*.log' -mtime +30 -delete`,
    },
  ],
}

export default config
