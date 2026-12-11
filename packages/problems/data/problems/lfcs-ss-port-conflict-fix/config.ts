import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "lfcs-ss-port-conflict-fix"

const config: ProblemConfig = {
  id: 122,
  slug: SLUG,
  title: "Resolve TCP Port Conflict with ss",
  description:
    "Use ss or lsof to identify and stop a rogue listener occupying TCP 127.0.0.1:8085, start the real billing API via /usr/local/bin/start-api.sh, and verify /status.",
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
  tags: ["lfcs", "networking", "ss", "ports", "troubleshooting"],
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `set -e
pid=$(ss -tlnp | awk '/127\\.0\\.0\\.1:8085/ { if (match($0, /pid=[0-9]+/)) print substr($0, RSTART+4, RLENGTH-4) }' | head -n 1)
kill "$pid"
for _ in $(seq 1 30); do
  if ! ss -tln | grep -q '127\\.0\\.0\\.1:8085[[:space:]]'; then
    break
  fi
  sleep 0.1
done
/usr/local/bin/start-api.sh`,
    },
    {
      testcase: "all",
      pass: true,
      input: `set -e
lsof -ti tcp:8085 | xargs -r kill
for _ in $(seq 1 30); do
  if ! lsof -ti tcp:8085 >/dev/null 2>&1; then
    break
  fi
  sleep 0.1
done
/usr/local/bin/start-api.sh`,
    },
    {
      // Trap: tries to start API without killing the rogue process holding port 8085
      testcase: "all",
      pass: false,
      input: `/usr/local/bin/start-api.sh || true`,
    },
    {
      // Trap: kills rogue listener but forgets to start the real billing API
      testcase: "all",
      pass: false,
      input: `set -e
lsof -ti tcp:8085 | xargs -r kill`,
    },
  ],
}

export default config
