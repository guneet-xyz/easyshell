import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "lfcs-lsof-deleted-open-files"

const config: ProblemConfig = {
  id: 130,
  slug: SLUG,
  title: "Reclaim Disk Space from Deleted Open Files",
  description:
    "Identify the running process holding the deleted 12 MiB /var/log/legacy/ghost.log file open using lsof +L1 or /proc, record its original PID in /srv/storage/reclaimed.txt, and reclaim the leaked disk space cleanly.",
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
  tags: ["lfcs", "storage", "lsof", "procfs", "disk-space", "troubleshooting"],
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      // Pass 1: Zero-downtime FD truncation via /proc/<pid>/fd/<fd>
      testcase: "all",
      pass: true,
      input: `set -e
line=$(lsof +L1 2>/dev/null | grep 'ghost.log' | head -n 1)
pid=$(printf '%s\n' "$line" | awk '{print $2}')
fd=$(printf '%s\n' "$line" | awk '{print $4}' | tr -dc '0-9')
mkdir -p /srv/storage
printf '%s\n' "$pid" > /srv/storage/reclaimed.txt
: > "/proc/\${pid}/fd/\${fd}"`,
    },
    {
      // Pass 2: Record original PID from /proc/*/fd and restart worker cleanly
      testcase: "all",
      pass: true,
      input: `set -e
pid=""
for fdlink in /proc/[0-9]*/fd/*; do
  target=$(readlink "$fdlink" 2>/dev/null || true)
  case "$target" in
    *"/var/log/legacy/ghost.log (deleted)"*)
      pid=$(printf '%s' "$fdlink" | cut -d/ -f3)
      break
      ;;
  esac
done
mkdir -p /srv/storage
printf '%s\n' "$pid" > /srv/storage/reclaimed.txt
/usr/local/bin/restart-log-writer.sh`,
    },
    {
      // Trap 1: Records original PID but never reclaims the leaked 12 MiB FD
      testcase: "all",
      pass: false,
      input: `set -e
pid=$(lsof +L1 2>/dev/null | awk '/ghost\.log/ {print $2; exit}')
printf '%s\n' "$pid" > /srv/storage/reclaimed.txt`,
    },
    {
      // Trap 2: Kills log-writer.sh without restarting the service
      testcase: "all",
      pass: false,
      input: `set -e
pid=$(lsof +L1 2>/dev/null | awk '/ghost\.log/ {print $2; exit}')
printf '%s\n' "$pid" > /srv/storage/reclaimed.txt
kill -9 "$pid"`,
    },
    {
      // Trap 3: Restarts first, then writes the NEW PID instead of the original PID
      testcase: "all",
      pass: false,
      input: `set -e
/usr/local/bin/restart-log-writer.sh
new_pid=$(pgrep -f '/usr/local/bin/log-writer\.sh' | head -n 1)
printf '%s\n' "$new_pid" > /srv/storage/reclaimed.txt`,
    },
  ],
}

export default config
