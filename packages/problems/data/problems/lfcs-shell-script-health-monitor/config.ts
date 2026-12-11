import type { ProblemConfig } from "@easyshell/problems/schema"

const SLUG = "lfcs-shell-script-health-monitor"

const config: ProblemConfig = {
  id: 108,
  slug: SLUG,
  title: "Shell Script Target Health Monitor",
  description:
    "Write an executable Bash health-monitoring script at /usr/local/bin/check-targets.sh that validates configured files against minimum byte sizes, prints OK/FAIL statuses, appends log summaries, and exits 0 or 1.",
  difficulty: "hard",
  runtime: "linux-container",
  terminal_mode: "pty",
  grading_mode: "live_verify",
  resource_limits: {
    memory_mb: 256,
    cpus: 0.5,
    network_mode: "none",
    timeout_ms: 60_000,
  },
  tags: ["lfcs", "bash", "scripting", "monitoring", "essential-commands"],
  testcases: [{ id: 1, public: true }],
  tests: [
    {
      testcase: "all",
      pass: true,
      input: `set -e
cat <<'EOF' > /usr/local/bin/check-targets.sh
#!/usr/bin/env bash
set -euo pipefail

CONFIG="\${1:-/etc/health/targets.conf}"
LOG_FILE="/var/log/target-health.log"

if [[ ! -r "$CONFIG" ]]; then
  echo "Config file not found: $CONFIG" >&2
  exit 1
fi

passed=0
failed=0

while IFS= read -r line || [[ -n "$line" ]]; do
  # Skip blank lines and comment lines
  if [[ "$line" =~ ^[[:space:]]*$ ]] || [[ "$line" =~ ^[[:space:]]*# ]]; then
    continue
  fi

  IFS=: read -r name filepath min_bytes <<< "$line"
  if [[ -f "$filepath" ]]; then
    size=$(stat -c '%s' "$filepath")
    if (( size >= min_bytes )); then
      echo "OK $name"
      passed=$((passed + 1))
      continue
    fi
  fi

  echo "FAIL $name"
  failed=$((failed + 1))
done < "$CONFIG"

printf '%s config=%s passed=%d failed=%d\\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$CONFIG" "$passed" "$failed" >> "$LOG_FILE"

if (( failed > 0 )); then
  exit 1
fi
exit 0
EOF
chmod 0755 /usr/local/bin/check-targets.sh`,
    },
    {
      testcase: "all",
      pass: true,
      input: `set -e
cat <<'EOF' > /usr/local/bin/check-targets.sh
#!/bin/bash
set -u

cfg="\${1:-/etc/health/targets.conf}"
[ -f "$cfg" ] || exit 1

ok_count=0
fail_count=0

while IFS=: read -r name path min_size || [ -n "$name" ]; do
  case "$name" in
    ""|\\#*|[[:space:]]*\\#*) continue ;;
  esac
  if [ -z "$path" ] || [ -z "$min_size" ]; then
    continue
  fi
  if [ -f "$path" ]; then
    actual=$(wc -c < "$path" | tr -d '[:space:]')
    if [ "$actual" -ge "$min_size" ]; then
      printf 'OK %s\\n' "$name"
      ok_count=$((ok_count + 1))
    else
      printf 'FAIL %s\\n' "$name"
      fail_count=$((fail_count + 1))
    fi
  else
    printf 'FAIL %s\\n' "$name"
    fail_count=$((fail_count + 1))
  fi
done < "$cfg"

printf '%s passed=%d failed=%d\\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$ok_count" "$fail_count" >> /var/log/target-health.log
[ "$fail_count" -eq 0 ]
EOF
chmod 0755 /usr/local/bin/check-targets.sh`,
    },
    {
      // Trap: overwrites /var/log/target-health.log with '>' instead of appending with '>>'
      testcase: "all",
      pass: false,
      input: `set -e
cat <<'EOF' > /usr/local/bin/check-targets.sh
#!/usr/bin/env bash
set -euo pipefail

CONFIG="\${1:-/etc/health/targets.conf}"
passed=0
failed=0
while IFS= read -r line || [[ -n "$line" ]]; do
  [[ "$line" =~ ^[[:space:]]*$ ]] && continue
  [[ "$line" =~ ^[[:space:]]*# ]] && continue
  IFS=: read -r name filepath min_bytes <<< "$line"
  if [[ -f "$filepath" ]] && (( $(stat -c '%s' "$filepath") >= min_bytes )); then
    echo "OK $name"
    passed=$((passed + 1))
  else
    echo "FAIL $name"
    failed=$((failed + 1))
  fi
done < "$CONFIG"
printf 'passed=%d failed=%d\\n' "$passed" "$failed" > /var/log/target-health.log
(( failed == 0 ))
EOF
chmod 0755 /usr/local/bin/check-targets.sh`,
    },
    {
      // Trap: uses strict '>' instead of '>=' and always exits 0 even when targets fail
      testcase: "all",
      pass: false,
      input: `set -e
cat <<'EOF' > /usr/local/bin/check-targets.sh
#!/usr/bin/env bash
CONFIG="\${1:-/etc/health/targets.conf}"
passed=0
failed=0
while IFS= read -r line || [[ -n "$line" ]]; do
  [[ "$line" =~ ^[[:space:]]*$ ]] && continue
  [[ "$line" =~ ^[[:space:]]*# ]] && continue
  IFS=: read -r name filepath min_bytes <<< "$line"
  if [[ -f "$filepath" ]] && (( $(stat -c '%s' "$filepath") > min_bytes )); then
    echo "OK $name"
    passed=$((passed + 1))
  else
    echo "FAIL $name"
    failed=$((failed + 1))
  fi
done < "$CONFIG"
printf 'passed=%d failed=%d\\n' "$passed" "$failed" >> /var/log/target-health.log
exit 0
EOF
chmod 0755 /usr/local/bin/check-targets.sh`,
    },
    {
      // Trap: ignores $1 and hardcodes /etc/health/targets.conf
      testcase: "all",
      pass: false,
      input: `set -e
cat <<'EOF' > /usr/local/bin/check-targets.sh
#!/usr/bin/env bash
CONFIG="/etc/health/targets.conf"
passed=0
failed=0
while IFS= read -r line || [[ -n "$line" ]]; do
  [[ "$line" =~ ^[[:space:]]*$ ]] && continue
  [[ "$line" =~ ^[[:space:]]*# ]] && continue
  IFS=: read -r name filepath min_bytes <<< "$line"
  if [[ -f "$filepath" ]] && (( $(stat -c '%s' "$filepath") >= min_bytes )); then
    echo "OK $name"
    passed=$((passed + 1))
  else
    echo "FAIL $name"
    failed=$((failed + 1))
  fi
done < "$CONFIG"
printf 'passed=%d failed=%d\\n' "$passed" "$failed" >> /var/log/target-health.log
(( failed == 0 ))
EOF
chmod 0755 /usr/local/bin/check-targets.sh`,
    },
  ],
}

export default config
