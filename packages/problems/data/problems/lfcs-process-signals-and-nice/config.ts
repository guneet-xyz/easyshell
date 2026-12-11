import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "lfcs-process-signals-and-nice"

const config: ProblemConfig = {
  id: 109,
  slug: SLUG,
  title: "Process Signals, Renice, and Reporting",
  description:
    "Gracefully terminate a runaway worker process with SIGTERM, renice a running batch worker to priority 10, and record its PID and final nice value in /srv/ops/process-report.txt.",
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
  tags: ["lfcs", "processes", "signals", "nice", "renice", "operations"],
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `set -e
runaway_pid=$(pgrep -f '/usr/local/bin/runaway-worker' | head -n 1)
kill -TERM "$runaway_pid"
sleep 0.3
batch_pid=$(pgrep -f '/usr/local/bin/batch-worker' | head -n 1)
renice -n 10 -p "$batch_pid" >/dev/null
ni=$(ps -o ni= -p "$batch_pid" | tr -d ' ')
mkdir -p /srv/ops
printf 'PID=%s\nNICE=%s\n' "$batch_pid" "$ni" > /srv/ops/process-report.txt`,
    },
    {
      testcase: "all",
      pass: true,
      input: `set -e
pkill -15 -f '/usr/local/bin/runaway-worker'
sleep 0.3
batch_pid=$(ps -eo pid=,args= | awk '/\\/usr\\/local\\/bin\\/batch-worker/ {print $1; exit}')
renice 10 "$batch_pid" >/dev/null
cat <<EOF > /srv/ops/process-report.txt
PID=$batch_pid
NICE=10
EOF`,
    },
    {
      // Trap: killed runaway-worker with SIGKILL (-9) instead of graceful SIGTERM
      testcase: "all",
      pass: false,
      input: `set -e
runaway_pid=$(pgrep -f '/usr/local/bin/runaway-worker' | head -n 1)
kill -9 "$runaway_pid"
sleep 0.2
batch_pid=$(pgrep -f '/usr/local/bin/batch-worker' | head -n 1)
renice -n 10 -p "$batch_pid" >/dev/null
printf 'PID=%s\nNICE=10\n' "$batch_pid" > /srv/ops/process-report.txt`,
    },
    {
      // Trap: wrote NICE=10 in the report without actually renicing batch-worker
      testcase: "all",
      pass: false,
      input: `set -e
pkill -TERM -f '/usr/local/bin/runaway-worker'
sleep 0.3
batch_pid=$(pgrep -f '/usr/local/bin/batch-worker' | head -n 1)
printf 'PID=%s\nNICE=10\n' "$batch_pid" > /srv/ops/process-report.txt`,
    },
    {
      // Trap: terminated both runaway-worker and batch-worker
      testcase: "all",
      pass: false,
      input: `set -e
batch_pid=$(pgrep -f '/usr/local/bin/batch-worker' | head -n 1)
pkill -TERM -f '/usr/local/bin/runaway-worker'
pkill -TERM -f '/usr/local/bin/batch-worker'
sleep 0.3
printf 'PID=%s\nNICE=10\n' "$batch_pid" > /srv/ops/process-report.txt`,
    },
  ],
}

export default config
