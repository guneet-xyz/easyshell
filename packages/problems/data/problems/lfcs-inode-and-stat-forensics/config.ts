import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "lfcs-inode-and-stat-forensics"

const config: ProblemConfig = {
  id: 107,
  slug: SLUG,
  title: "Inode & File Metadata Forensics",
  description:
    "Investigate /srv/forensics using file, stat, and find -inum to identify a disguised script, all hardlink aliases of anchor.dat, and the newest regular file.",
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
  tags: ["lfcs", "file", "stat", "inodes", "find", "essential-commands"],
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `set -e
newest=$(find /srv/forensics -type f -printf '%T@ %f\\n' | sort -n | tail -n 1 | awk '{print $2}')
disguised=$(find /srv/forensics -type f -name '*.txt' -exec file {} + | awk -F: '/shell script|executable/ {print $1; exit}')
ino=$(stat -c '%i' /srv/forensics/anchor.dat)
find /srv/forensics -inum "$ino" | sort > /srv/forensics/aliases.txt
printf '%s\\n' "$disguised" > /srv/forensics/disguised.txt
printf '%s\\n' "$newest" > /srv/forensics/newest.txt`,
    },
    {
      testcase: "all",
      pass: true,
      input: `set -e
newest_path=$(find /srv/forensics -type f -exec stat -c '%Y %n' {} + | sort -n | tail -n 1 | awk '{print $2}')
basename "$newest_path" > /srv/forensics/newest.txt
find /srv/forensics -samefile /srv/forensics/anchor.dat | LC_ALL=C sort > /srv/forensics/aliases.txt
printf '/srv/forensics/docs/notes.txt\\n' > /srv/forensics/disguised.txt`,
    },
    {
      // Trap: matched aliases by md5sum instead of inode (wrongly includes copy-not-hardlink.dat)
      testcase: "all",
      pass: false,
      input: `set -e
newest=$(find /srv/forensics -type f -printf '%T@ %f\\n' | sort -n | tail -n 1 | awk '{print $2}')
hash=$(md5sum /srv/forensics/anchor.dat | awk '{print $1}')
find /srv/forensics -type f -exec md5sum {} + | awk -v h="$hash" '$1 == h {print $2}' | sort > /srv/forensics/aliases.txt
printf '/srv/forensics/docs/notes.txt\\n' > /srv/forensics/disguised.txt
printf '%s\\n' "$newest" > /srv/forensics/newest.txt`,
    },
    {
      // Trap: created report files first, then searched for newest file without excluding the newly created reports
      testcase: "all",
      pass: false,
      input: `set -e
printf '/srv/forensics/docs/notes.txt\\n' > /srv/forensics/disguised.txt
find /srv/forensics -inum "$(stat -c '%i' /srv/forensics/anchor.dat)" | sort > /srv/forensics/aliases.txt
find /srv/forensics -type f -printf '%T@ %f\\n' | sort -n | tail -n 1 | awk '{print $2}' > /srv/forensics/newest.txt`,
    },
    {
      // Trap: wrote full path into newest.txt instead of the filename (basename)
      testcase: "all",
      pass: false,
      input: `set -e
newest_full=$(find /srv/forensics -type f -printf '%T@ %p\\n' | sort -n | tail -n 1 | awk '{print $2}')
find /srv/forensics -inum "$(stat -c '%i' /srv/forensics/anchor.dat)" | sort > /srv/forensics/aliases.txt
printf '/srv/forensics/docs/notes.txt\\n' > /srv/forensics/disguised.txt
printf '%s\\n' "$newest_full" > /srv/forensics/newest.txt`,
    },
  ],
}

export default config
