import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "sre-deleted-log-fd-leak"

const config: ProblemConfig = {
  id: 140,
  slug: SLUG,
  title: "Reclaim Deleted Log File Descriptor Without Killing Sibling Daemon",
  description:
    "Disk usage alerts fired even though /var/log/ingest/events.log was deleted. Use lsof +L1 or /proc/<pid>/fd to locate the daemon holding the deleted 16 MiB log file open, trigger a clean log reopen via SIGHUP (or controlled restart per the runbook), and keep the healthy sibling payments-worker daemon untouched.",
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
  tags: ["troubleshooting", "processes", "storage", "logs"],
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `set -e
pid=$(pgrep -f '/usr/local/bin/ingest-daemon' | head -n 1)
kill -HUP "$pid"
sleep 0.2`,
    },
    {
      testcase: "all",
      pass: true,
      input: `set -e
/usr/local/bin/restart-ingest.sh`,
    },
    {
      // Trap: kills ingest-daemon with SIGKILL without restarting or reopening log
      testcase: "all",
      pass: false,
      input: `set -e
pkill -9 -f '/usr/local/bin/ingest-daemon'
sleep 0.2`,
    },
    {
      // Trap: kills healthy sibling payments-worker along with ingest-daemon
      testcase: "all",
      pass: false,
      input: `set -e
pkill -9 -f '/usr/local/bin/payments-worker'
/usr/local/bin/restart-ingest.sh`,
    },
  ],
}

export default config
