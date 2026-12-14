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

out="/home/coffee-total.txt"
src="/home/expenses.csv"
expected_src_sha="76ccb0df49e2d3bec8fe8e6db8667085aeffc1e7a7a58f952a3086c975d1b63f"
expected_total="92.60"

# Check 1 (20 pts): Output file exists and is formatted to exactly two decimal places
c1_pass=false
c1_msg="File /home/coffee-total.txt does not exist."
val=""
if [ -f "$out" ]; then
  trimmed=$(tr -d ' \t\r' < "$out" | sed '/^$/d')
  line_count=$(printf '%s\n' "$trimmed" | sed '/^$/d' | wc -l | tr -d ' ')
  if [ -z "$trimmed" ]; then
    c1_msg="/home/coffee-total.txt exists but is empty."
  elif [ "$line_count" -ne 1 ]; then
    c1_msg="/home/coffee-total.txt must contain a single total on one line (found ${line_count} lines)."
  elif printf '%s\n' "$trimmed" | grep -Eq '^[0-9]+\.[0-9]{2}$'; then
    val="$trimmed"
    c1_pass=true
    c1_msg="/home/coffee-total.txt exists and is formatted to two decimal places (${val})."
  else
    c1_msg="/home/coffee-total.txt must be formatted with exactly two decimal places like 92.60 (got: ${trimmed}; use printf '%.2f\\n')."
  fi
fi
add_check "Output file /home/coffee-total.txt exists and uses two decimal places" "$c1_pass" 20 "$c1_msg"

# Check 2 (65 pts): Total equals 92.60 (exact "coffee" category only)
c2_pass=false
c2_msg="Cannot verify coffee total until /home/coffee-total.txt contains a valid two-decimal amount."
if [ "$c1_pass" = "true" ]; then
  if [ "$val" = "$expected_total" ]; then
    c2_pass=true
    c2_msg="Exact coffee spending total matches (${expected_total})."
  else
    c2_msg="Expected total ${expected_total} for exact category 'coffee', but got ${val} (exclude decoys like 'coffee beans', 'iced coffee', 'coffee mugs', and 'coffee machine repair')."
  fi
fi
add_check "Sum of exact 'coffee' expenses equals 92.60" "$c2_pass" 65 "$c2_msg"

# Check 3 (15 pts): Original /home/expenses.csv is intact
c3_pass=false
c3_msg="Original /home/expenses.csv is missing."
if [ -f "$src" ]; then
  got_sha=$(sha256sum "$src" | awk '{print $1}')
  if [ "$got_sha" = "$expected_src_sha" ]; then
    c3_pass=true
    c3_msg="Original /home/expenses.csv is intact."
  else
    c3_msg="Original /home/expenses.csv was modified; leave input fixtures untouched."
  fi
fi
add_check "Original /home/expenses.csv is preserved intact" "$c3_pass" 15 "$c3_msg"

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
