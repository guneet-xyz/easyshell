#!/bin/sh
set -u

score=0
max_score=100
checks_json='[]'

add_check() {
  _name="$1"
  _passed="$2"
  _weight="$3"
  _msg="$4"
  if [ "$_passed" = "true" ]; then
    score=$((score + _weight))
  fi
  checks_json=$(jq -cn \
    --argjson checks "$checks_json" \
    --arg name "$_name" \
    --argjson passed "$_passed" \
    --argjson weight "$_weight" \
    --arg message "$_msg" \
    '$checks + [{name: $name, passed: $passed, weight: $weight, message: $message}]')
}

out="/home/errors.log"
src="/home/services.log"
expected_src_sha="7011b743359fa9f753f1e4e75e3267e529ec54f39eee0ab486192f51b7a6941c"
expected_out_sha="ba85df3ab0414f21d557c9ef3d56ccebcc62dd151b43da9484d3c977b03ba52c"
expected_count=30

# Check 1 (20 pts): /home/errors.log exists and is compact NDJSON (one JSON object per line)
c1_pass=false
c1_msg="File /home/errors.log does not exist."
line_count=0
if [ -f "$out" ]; then
  if [ ! -s "$out" ]; then
    c1_msg="/home/errors.log exists but is empty."
  else
    bad_lines=0
    while IFS= read -r line || [ -n "$line" ]; do
      if [ -z "$line" ]; then
        bad_lines=$((bad_lines + 1))
        continue
      fi
      line_count=$((line_count + 1))
      if ! printf '%s\n' "$line" | jq -e 'type == "object"' >/dev/null 2>&1; then
        bad_lines=$((bad_lines + 1))
      fi
    done < "$out"
    if [ "$bad_lines" -gt 0 ]; then
      c1_msg="/home/errors.log must contain one compact JSON object per line (use jq -c; found ${bad_lines} invalid/multi-line line(s))."
    else
      c1_pass=true
      c1_msg="/home/errors.log contains ${line_count} compact JSON object line(s)."
    fi
  fi
fi
add_check "Output /home/errors.log exists as compact NDJSON" "$c1_pass" 20 "$c1_msg"

# Check 2 (65 pts): Exact authentication warning/error logs in original order
c2_pass=false
c2_msg="Cannot verify filtered logs until /home/errors.log contains valid compact NDJSON."
if [ "$c1_pass" = "true" ]; then
  got_sha=$(jq -cS '.' "$out" 2>/dev/null | sha256sum | awk '{print $1}')
  if [ "$got_sha" = "$expected_out_sha" ]; then
    c2_pass=true
    c2_msg="All ${expected_count} authentication warning/error entries match in exact structure and order."
  else
    non_auth=$(jq -s '[.[] | select(.service != "authentication")] | length' "$out" 2>/dev/null || echo "?")
    bad_lvl=$(jq -s '[.[] | select(.level != "warning" and .level != "error")] | length' "$out" 2>/dev/null || echo "?")
    if [ "$non_auth" != "0" ]; then
      c2_msg="Found ${non_auth} entry/entries from non-authentication services (check parentheses around (.level == \"warning\" or .level == \"error\"))."
    elif [ "$bad_lvl" != "0" ]; then
      c2_msg="Found ${bad_lvl} entry/entries whose level is not warning or error."
    else
      c2_msg="Expected ${expected_count} matching entries in original order, got ${line_count}."
    fi
  fi
fi
add_check "Exact authentication warning/error logs preserved in order" "$c2_pass" 65 "$c2_msg"

# Check 3 (15 pts): Original /home/services.log is preserved intact
c3_pass=false
c3_msg="Original /home/services.log is missing."
if [ -f "$src" ]; then
  got_src_sha=$(sha256sum "$src" | awk '{print $1}')
  if [ "$got_src_sha" = "$expected_src_sha" ]; then
    c3_pass=true
    c3_msg="Original /home/services.log is intact."
  else
    c3_msg="Original /home/services.log was modified; leave input fixtures untouched."
  fi
fi
add_check "Original /home/services.log is preserved intact" "$c3_pass" 15 "$c3_msg"

overall=false
if [ "$score" -eq "$max_score" ]; then
  overall=true
fi

jq -cn \
  --argjson passed "$overall" \
  --argjson score "$score" \
  --argjson max_score "$max_score" \
  --argjson checks "$checks_json" \
  '{passed: $passed, score: $score, max_score: $max_score, checks: $checks}'

if [ "$overall" = "true" ]; then
  exit 0
fi
exit 1
