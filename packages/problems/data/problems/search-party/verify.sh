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
src="/home/query.txt"
expected_src_sha="d588f28cbbabb464bf7e8e6d6f5e58ed90849b363d6d2d1eb786286001ba0260"
expected_query="C++ & C# = 100% #fun 🔥"

# Check 1 (20 pts): /home/count.txt exists and contains a single integer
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
    c1_msg="/home/count.txt exists and contains an integer (${val})."
  else
    c1_msg="/home/count.txt does not contain a valid integer (got: ${cleaned})."
  fi
fi
add_check "Output /home/count.txt exists and contains a single integer" "$c1_pass" 20 "$c1_msg"

# Check 2 (65 pts): Count matches live properly URL-encoded GET /search result
c2_pass=false
c2_msg="Cannot verify count until /home/count.txt contains a single integer."
if [ "$c1_pass" = "true" ]; then
  expected_count=$(curl -sG --data-urlencode "q=${expected_query}" http://localhost:4000/search 2>/dev/null | jq -r '.count // ""' 2>/dev/null || true)
  if [ -n "$expected_count" ] && [ "$val" = "$expected_count" ]; then
    c2_pass=true
    c2_msg="Search count matches exactly (${expected_count})."
  elif [ -z "$expected_count" ]; then
    c2_msg="Could not reach http://localhost:4000/search to verify count."
  else
    c2_msg="Expected count ${expected_count}, got ${val} (make sure +, &, #, =, %, spaces, and emoji are all URL-encoded with curl -G --data-urlencode)."
  fi
fi
add_check "Count matches properly URL-encoded GET /search result" "$c2_pass" 65 "$c2_msg"

# Check 3 (15 pts): Original /home/query.txt is preserved intact
c3_pass=false
c3_msg="Original /home/query.txt is missing."
if [ -f "$src" ]; then
  got_src_sha=$(sha256sum "$src" | awk '{print $1}')
  if [ "$got_src_sha" = "$expected_src_sha" ]; then
    c3_pass=true
    c3_msg="Original /home/query.txt is intact."
  else
    c3_msg="Original /home/query.txt was modified; leave input fixtures untouched."
  fi
fi
add_check "Original /home/query.txt is preserved intact" "$c3_pass" 15 "$c3_msg"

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
