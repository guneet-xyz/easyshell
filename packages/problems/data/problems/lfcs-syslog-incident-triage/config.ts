import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "lfcs-syslog-incident-triage"

const config: ProblemConfig = {
  id: 117,
  slug: SLUG,
  title: "Syslog Incident Triage and JSON Summary",
  description:
    "Analyze multi-service logs in /var/log/incidents/app.log and /var/log/incidents/auth.log using standard CLI tools and write a structured triage summary to /srv/triage/summary.json.",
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
  tags: ["lfcs", "syslog", "logging", "triage", "jq", "awk", "operations"],
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `set -e
top_line=$(awk '$6 == "ERROR" { svc=$5; sub(/\\[[0-9]+\\]:$/, "", svc); count[svc]++ } END { for (s in count) print count[s], s }' /var/log/incidents/app.log | sort -rn | head -n 1)
error_count=$(printf '%s\n' "$top_line" | awk '{print $1}')
top_service=$(printf '%s\n' "$top_line" | awk '{print $2}')
oom_pid=$(awk '/Out of memory: Killed process/ { for (i=1; i<=NF; i++) if ($i=="process") { print $(i+1); exit } }' /var/log/incidents/app.log)
users_json=$(awk '/Failed password for / {
  for (i=1; i<=NF; i++) {
    if ($i=="for") {
      if ($(i+1)=="invalid" && $(i+2)=="user") print $(i+3)
      else print $(i+1)
      break
    }
  }
}' /var/log/incidents/auth.log | sort -u | jq -R . | jq -s .)
mkdir -p /srv/triage
jq -n \
  --arg svc "$top_service" \
  --argjson cnt "$error_count" \
  --argjson users "$users_json" \
  --argjson pid "$oom_pid" \
  '{top_error_service: $svc, error_count: $cnt, failed_ssh_users: $users, oom_pid: $pid}' > /srv/triage/summary.json`,
    },
    {
      testcase: "all",
      pass: true,
      input: `set -e
top=$(grep ' ERROR ' /var/log/incidents/app.log | awk '{print $5}' | sed 's/\\[.*//' | sort | uniq -c | sort -rn | head -n 1)
cnt=$(echo "$top" | awk '{print $1}')
svc=$(echo "$top" | awk '{print $2}')
pid=$(grep -oE 'Killed process [0-9]+' /var/log/incidents/app.log | awk '{print $3}' | head -n 1)
users=$(grep 'Failed password for' /var/log/incidents/auth.log | sed -E 's/.*Failed password for (invalid user )?([^ ]+) from.*/\\2/' | sort -u | jq -R . | jq -s .)
jq -n --arg s "$svc" --argjson c "$cnt" --argjson u "$users" --argjson p "$pid" \
  '{top_error_service:$s,error_count:$c,failed_ssh_users:$u,oom_pid:$p}' > /srv/triage/summary.json`,
    },
    {
      // Trap: forgot to handle "invalid user <name>" (captured "invalid" instead of admin/deploy)
      testcase: "all",
      pass: false,
      input: `set -e
cat <<'EOF' > /srv/triage/summary.json
{
  "top_error_service": "payments-worker",
  "error_count": 7,
  "failed_ssh_users": ["backup", "invalid", "root"],
  "oom_pid": 6482
}
EOF`,
    },
    {
      // Trap: encoded numeric fields as strings instead of JSON numbers
      testcase: "all",
      pass: false,
      input: `set -e
cat <<'EOF' > /srv/triage/summary.json
{
  "top_error_service": "payments-worker",
  "error_count": "7",
  "failed_ssh_users": ["admin", "backup", "deploy", "root"],
  "oom_pid": "6482"
}
EOF`,
    },
    {
      // Trap: included accepted SSH users or unsorted/duplicated failed_ssh_users
      testcase: "all",
      pass: false,
      input: `set -e
cat <<'EOF' > /srv/triage/summary.json
{
  "top_error_service": "payments-worker",
  "error_count": 7,
  "failed_ssh_users": ["root", "deploy", "backup", "admin", "alice"],
  "oom_pid": 6482
}
EOF`,
    },
  ],
}

export default config
