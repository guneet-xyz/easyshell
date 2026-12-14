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

out="/home/unique-visitors.txt"
src="/home/access.log"
expected_src_sha="3aadeda2aefc17019f21f96dba79046534616a88be1c76efffe8b1abfe2379d5"
expected_unique=85
total_lines=680
unsorted_runs=676

# Check 1 (20 pts): /home/unique-visitors.txt exists and contains a single integer
c1_pass=false
c1_msg="File /home/unique-visitors.txt does not exist."
trimmed=""
if [ -f "$out" ]; then
  if [ ! -s "$out" ]; then
    c1_msg="/home/unique-visitors.txt exists but is empty."
  else
    line_count=0
    first_line=""
    while IFS= read -r line || [ -n "$line" ]; do
      line_count=$((line_count + 1))
      if [ "$line_count" -eq 1 ]; then
        first_line="$line"
      fi
    done < "$out"
    trimmed=$(printf '%s' "$first_line" | tr -d ' \t\r')
    if [ "$line_count" -ne 1 ]; then
      c1_msg="/home/unique-visitors.txt should contain a single line with just the count, found ${line_count} lines."
    elif ! printf '%s\n' "$trimmed" | grep -Eq '^[0-9]+$'; then
      c1_msg="/home/unique-visitors.txt must contain only an integer count (no filename or extra text)."
    else
      c1_pass=true
      c1_msg="/home/unique-visitors.txt exists with a single integer value."
    fi
  fi
fi
add_check "Output /home/unique-visitors.txt contains a single integer" "$c1_pass" 20 "$c1_msg"

# Check 2 (65 pts): Count equals the exact number of unique client IPs
c2_pass=false
c2_msg="Cannot verify visitor count until /home/unique-visitors.txt contains a single integer."
if [ "$c1_pass" = "true" ]; then
  if [ "$trimmed" -eq "$expected_unique" ]; then
    c2_pass=true
    c2_msg="Unique visitor count matches /home/access.log (${expected_unique} unique IPs)."
  elif [ "$trimmed" -eq "$total_lines" ]; then
    c2_msg="Got ${trimmed}, which is the total number of requests rather than unique IP addresses."
  elif [ "$trimmed" -eq "$unsorted_runs" ]; then
    c2_msg="Got ${trimmed}, which looks like uniq without sort (non-adjacent duplicates were not collapsed)."
  else
    c2_msg="Got ${trimmed}, which does not match the number of unique IP addresses in /home/access.log."
  fi
fi
add_check "Unique visitor count is accurate" "$c2_pass" 65 "$c2_msg"

# Check 3 (15 pts): Original /home/access.log is preserved intact
c3_pass=false
c3_msg="Original /home/access.log is missing."
if [ -f "$src" ]; then
  got_sha=$(sha256sum "$src" | awk '{print $1}')
  if [ "$got_sha" = "$expected_src_sha" ]; then
    c3_pass=true
    c3_msg="Original /home/access.log is intact."
  else
    c3_msg="Original /home/access.log was modified; leave input fixtures untouched."
  fi
fi
add_check "Original /home/access.log is preserved intact" "$c3_pass" 15 "$c3_msg"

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
