#!/bin/sh
set -u

score=0
max_score=100
OUT="/srv/triage/summary.json"

# Check 1 (25 pts): /srv/triage/summary.json exists and is a valid JSON object
c1_pass=false
c1_msg="File /srv/triage/summary.json does not exist."
if [ -f "$OUT" ]; then
  if jq -e 'type == "object"' "$OUT" >/dev/null 2>&1; then
    c1_pass=true
    c1_msg="/srv/triage/summary.json exists and is a valid JSON object."
    score=$((score + 25))
  else
    c1_msg="/srv/triage/summary.json is not a valid JSON object."
  fi
fi

# Check 2 (25 pts): top_error_service == "payments-worker" and error_count == 7 (integer)
c2_pass=false
c2_msg="Cannot verify top_error_service / error_count because summary.json is invalid."
if [ "$c1_pass" = "true" ]; then
  if jq -e '(.top_error_service | type == "string") and .top_error_service == "payments-worker" and (.error_count | type == "number") and .error_count == 7' "$OUT" >/dev/null 2>&1; then
    c2_pass=true
    c2_msg="top_error_service ('payments-worker') and error_count (7) are accurate."
    score=$((score + 25))
  else
    c2_msg="Expected top_error_service='payments-worker' (string) and error_count=7 (number)."
  fi
fi

# Check 3 (25 pts): failed_ssh_users == ["admin","backup","deploy","root"]
c3_pass=false
c3_msg="Cannot verify failed_ssh_users because summary.json is invalid."
if [ "$c1_pass" = "true" ]; then
  if jq -e '.failed_ssh_users == ["admin","backup","deploy","root"]' "$OUT" >/dev/null 2>&1; then
    c3_pass=true
    c3_msg="failed_ssh_users accurately lists the deduplicated, sorted failed SSH usernames."
    score=$((score + 25))
  else
    c3_msg="failed_ssh_users must be a deduplicated, alphabetically sorted JSON array of all Failed password users (handling 'invalid user')."
  fi
fi

# Check 4 (25 pts): oom_pid == 6482 (integer)
c4_pass=false
c4_msg="Cannot verify oom_pid because summary.json is invalid."
if [ "$c1_pass" = "true" ]; then
  if jq -e '(.oom_pid | type == "number") and .oom_pid == 6482' "$OUT" >/dev/null 2>&1; then
    c4_pass=true
    c4_msg="oom_pid (6482) matches the OOM-killed process in app.log."
    score=$((score + 25))
  else
    c4_msg="Expected oom_pid to be the integer PID killed by the OOM killer in /var/log/incidents/app.log."
  fi
fi

overall=false
if [ "$score" -eq "$max_score" ]; then
  overall=true
fi

printf '{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"summary.json is valid JSON object","passed":%s,"weight":25,"message":"%s"},{"name":"top_error_service and error_count accurate","passed":%s,"weight":25,"message":"%s"},{"name":"failed_ssh_users deduplicated and sorted","passed":%s,"weight":25,"message":"%s"},{"name":"oom_pid integer accurate","passed":%s,"weight":25,"message":"%s"}]}\n' \
  "$overall" "$score" "$max_score" \
  "$c1_pass" "$c1_msg" \
  "$c2_pass" "$c2_msg" \
  "$c3_pass" "$c3_msg" \
  "$c4_pass" "$c4_msg"

if [ "$overall" = "true" ]; then
  exit 0
fi
exit 1
