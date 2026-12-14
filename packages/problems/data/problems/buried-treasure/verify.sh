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

out="/home/total-gold.txt"
src="/home/map.json"
expected_src_sha="aaa633c0ba65b7b0e92bd9fdadcfcb008e8a7de20669aaef21d6c852161af59f"
expected_total="7698"

# Check 1 (20 pts): Output file exists and contains a single integer
c1_pass=false
c1_msg="File /home/total-gold.txt does not exist."
val=""
if [ -f "$out" ]; then
  trimmed=$(tr -d ' \t\r' < "$out" | sed '/^$/d')
  line_count=$(printf '%s\n' "$trimmed" | sed '/^$/d' | wc -l | tr -d ' ')
  if [ -z "$trimmed" ]; then
    c1_msg="/home/total-gold.txt exists but is empty."
  elif [ "$line_count" -ne 1 ]; then
    c1_msg="/home/total-gold.txt must contain a single integer on one line (found ${line_count} lines)."
  elif printf '%s\n' "$trimmed" | grep -Eq '^-?[0-9]+$'; then
    val="$trimmed"
    c1_pass=true
    c1_msg="/home/total-gold.txt exists and contains a single integer (${val})."
  else
    c1_msg="/home/total-gold.txt does not contain a valid integer (got: ${trimmed})."
  fi
fi
add_check "Output file /home/total-gold.txt exists and contains a single integer" "$c1_pass" 20 "$c1_msg"

# Check 2 (65 pts): Total gold equals 7698
c2_pass=false
c2_msg="Cannot verify gold total until /home/total-gold.txt contains a single integer."
if [ "$c1_pass" = "true" ]; then
  if [ "$val" = "$expected_total" ]; then
    c2_pass=true
    c2_msg="Total gold matches exactly (${expected_total})."
  else
    c2_msg="Expected total gold ${expected_total}, but got ${val} (only numeric values under exact key \"gold\" count; ignore decoys and strings)."
  fi
fi
add_check "Total numeric gold across /home/map.json equals 7698" "$c2_pass" 65 "$c2_msg"

# Check 3 (15 pts): Original /home/map.json is intact
c3_pass=false
c3_msg="Original /home/map.json is missing."
if [ -f "$src" ]; then
  got_sha=$(sha256sum "$src" | awk '{print $1}')
  if [ "$got_sha" = "$expected_src_sha" ]; then
    c3_pass=true
    c3_msg="Original /home/map.json is intact."
  else
    c3_msg="Original /home/map.json was modified; leave input fixtures untouched."
  fi
fi
add_check "Original /home/map.json is preserved intact" "$c3_pass" 15 "$c3_msg"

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
