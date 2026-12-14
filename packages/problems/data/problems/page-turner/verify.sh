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

out="/home/count.txt"
expected_count="7"

# Check 1 (25 pts): /home/count.txt exists and contains a single integer
c1_pass=false
c1_msg="File /home/count.txt does not exist."
val=""
if [ -f "$out" ]; then
  cleaned=$(tr -d ' \t\r' < "$out" | sed '/^$/d')
  line_count=$(printf '%s\n' "$cleaned" | sed '/^$/d' | wc -l | tr -d ' ')
  if [ -z "$cleaned" ]; then
    c1_msg="/home/count.txt exists but is empty."
  elif [ "$line_count" -ne 1 ]; then
    c1_msg="/home/count.txt must contain a single integer on one line (found ${line_count} lines)."
  elif printf '%s\n' "$cleaned" | grep -Eq '^[0-9]+$'; then
    val="$cleaned"
    c1_pass=true
    c1_msg="/home/count.txt exists and contains a single integer (${val})."
  else
    c1_msg="/home/count.txt does not contain a valid integer (got: ${cleaned})."
  fi
fi
add_check "Output /home/count.txt exists and contains a single integer" "$c1_pass" 25 "$c1_msg"

# Check 2 (75 pts): Count equals exact number of "The Strokes" posts across reachable pages
c2_pass=false
c2_msg="Cannot verify post count until /home/count.txt contains a single integer."
if [ "$c1_pass" = "true" ]; then
  if [ "$val" = "$expected_count" ]; then
    c2_pass=true
    c2_msg="Post count matches exactly (${expected_count} posts by \"The Strokes\" across reachable pages)."
  elif [ "$val" = "1" ]; then
    c2_msg="Got 1, which is only page 1; follow the .next link until it becomes null."
  elif [ "$val" = "12" ]; then
    c2_msg="Got 12, which comes from incrementing page numbers sequentially (1, 2, 3...) instead of following .next links (pages 2 and 5 are unlinked decoys)."
  elif [ "$val" = "21" ]; then
    c2_msg="Got 21, which includes lookalike authors (match .author == \"The Strokes\" strictly, case-sensitively)."
  else
    c2_msg="Expected ${expected_count} posts by exact author \"The Strokes\" across reachable pages (following .next from page 1), got ${val}."
  fi
fi
add_check "Exact count of \"The Strokes\" posts across reachable pages" "$c2_pass" 75 "$c2_msg"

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
