import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "rotated-and-zipped"

const config: ProblemConfig = {
  id: 57,
  slug: SLUG,
  title: "Rotated and Zipped",
  description: `Logrotate ate your evidence and gzipped it. Count the 404s anyway. 🗜️`,
  difficulty: "medium",
  tags: ["logs", "archives", "text-processing"],
  runtime: "alpine-shell",
  terminal_mode: "pty",
  grading_mode: "live_verify",
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `for f in /home/access.log*; do case "$f" in *.gz) zcat "$f" ;; *) cat "$f" ;; esac; done | awk '$9 == 404 {n++} END {print n + 0}' > /home/not-found-count.txt`,
    },
    {
      testcase: "all",
      pass: true,
      input: `{ cat access.log access.log.1 2>/dev/null; zcat access.log.*.gz; } | awk '$9 == 404' | wc -l > not-found-count.txt`,
    },
    {
      testcase: "all",
      pass: true,
      input: `cat access.log access.log.1 > /tmp/all.log 2>/dev/null; for f in access.log.*.gz; do gunzip -c "$f" >> /tmp/all.log; done; cut -d'"' -f3 /tmp/all.log | grep -c '^ 404 ' > /home/not-found-count.txt`,
    },
    {
      // Trap: grep -c 404 access.log* fails on binary .gz files and prints per-file counts.
      testcase: "all",
      pass: false,
      input: `grep -c 404 access.log* > not-found-count.txt`,
    },
    {
      // Trap: forgets the compressed .gz rotated logs.
      testcase: "all",
      pass: false,
      input: `cat access.log access.log.1 | awk '$9 == 404' | wc -l > not-found-count.txt`,
    },
    {
      // Trap: grepping ' 404 ' matches 404-byte responses and 404 ms latencies too.
      testcase: "all",
      pass: false,
      input: `{ cat access.log access.log.1 2>/dev/null; zcat access.log.*.gz; } | grep -c ' 404 ' > not-found-count.txt`,
    },
    {
      // Trap: gunzip in-place deletes original .gz archives, failing integrity check.
      testcase: "all",
      pass: false,
      input: `gunzip access.log.*.gz && cat access.log* | awk '$9 == 404' | wc -l > not-found-count.txt`,
    },
  ],
}

export default config
