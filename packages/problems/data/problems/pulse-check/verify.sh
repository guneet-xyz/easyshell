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

out="/home/status.txt"

# Check 1 (25 pts): /home/status.txt exists and contains a single 3-digit HTTP status code
c1_pass=false
c1_msg="File /home/status.txt does not exist."
val=""
if [ -f "$out" ]; then
  cleaned=$(tr -d '\r' < "$out" | sed '/^[[:space:]]*$/d')
  line_count=$(printf '%s\n' "$cleaned" | sed '/^$/d' | wc -l | tr -d ' ')
  if [ -z "$cleaned" ]; then
    c1_msg="/home/status.txt exists but is empty."
  elif [ "$line_count" -ne 1 ]; then
    c1_msg="/home/status.txt must contain only the 3-digit HTTP status code on one line (found ${line_count} lines; discard the HTML body with -o /dev/null)."
  elif printf '%s\n' "$cleaned" | grep -Eq '^[0-9]{3}$'; then
    val="$cleaned"
    c1_pass=true
    c1_msg="/home/status.txt exists and contains a 3-digit status code (${val})."
  else
    c1_msg="/home/status.txt must contain only a 3-digit HTTP status code (got: ${cleaned})."
  fi
fi
add_check "Output /home/status.txt contains a single 3-digit status code" "$c1_pass" 25 "$c1_msg"

# Check 2 (75 pts): Status code matches live GET /health status code
c2_pass=false
c2_msg="Cannot verify status code until /home/status.txt contains a 3-digit number."
if [ "$c1_pass" = "true" ]; then
  expected_code=$(curl -s -o /dev/null -w '%{http_code}' http://localhost:4000/health 2>/dev/null || true)
  if [ -n "$expected_code" ] && [ "$val" = "$expected_code" ]; then
    c2_pass=true
    c2_msg="Status code matches http://localhost:4000/health (${expected_code})."
  elif [ -z "$expected_code" ] || [ "$expected_code" = "000" ]; then
    c2_msg="Could not reach http://localhost:4000/health to verify status code."
  else
    c2_msg="Expected HTTP status code ${expected_code}, got ${val} (read the HTTP status code from the response header/curl -w, not decoy numbers in the HTML body)."
  fi
fi
add_check "Status code matches live http://localhost:4000/health response" "$c2_pass" 75 "$c2_msg"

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
