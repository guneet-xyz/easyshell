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

out="/home/codename.txt"
cr=$(printf '\r')

# Check 1 (20 pts): /home/codename.txt exists and contains a single non-empty line
c1_pass=false
c1_msg="File /home/codename.txt does not exist."
if [ -f "$out" ]; then
  if [ ! -s "$out" ]; then
    c1_msg="/home/codename.txt exists but is empty."
  else
    line_count=$(sed '/^[[:space:]]*$/d' "$out" | wc -l | tr -d ' ')
    if [ "$line_count" -ne 1 ]; then
      c1_msg="/home/codename.txt must contain only the codename on a single line (found ${line_count} lines; anchor your grep to ^x-secret-codename:)."
    else
      c1_pass=true
      c1_msg="/home/codename.txt exists with a single line."
    fi
  fi
fi
add_check "Output /home/codename.txt exists with a single line" "$c1_pass" 20 "$c1_msg"

# Check 2 (20 pts): No trailing carriage return (\r) from HTTP CRLF headers
c2_pass=false
c2_msg="Cannot verify line endings until /home/codename.txt has a single line."
if [ "$c1_pass" = "true" ]; then
  if grep -q "$cr" "$out"; then
    c2_msg="/home/codename.txt contains a carriage return (\\r) from raw HTTP headers; strip it with tr -d '\\r' or use curl -w '%header{x-secret-codename}'."
  else
    c2_pass=true
    c2_msg="/home/codename.txt has clean Unix line endings (no \\r)."
  fi
fi
add_check "No trailing carriage return (\\r) in /home/codename.txt" "$c2_pass" 20 "$c2_msg"

# Check 3 (60 pts): Value matches live X-Secret-Codename header exactly
c3_pass=false
c3_msg="Cannot verify codename until /home/codename.txt has a single clean line."
if [ "$c1_pass" = "true" ] && [ "$c2_pass" = "true" ]; then
  expected=$(curl -s -o /dev/null -w '%header{x-secret-codename}' http://localhost:4000/ 2>/dev/null || true)
  actual=$(cat "$out")
  if [ -n "$expected" ] && [ "$actual" = "$expected" ]; then
    c3_pass=true
    c3_msg="Codename matches X-Secret-Codename header exactly (${expected})."
  elif [ -z "$expected" ]; then
    c3_msg="Could not read X-Secret-Codename from http://localhost:4000/."
  elif printf '%s' "$actual" | grep -qi 'x-secret-codename'; then
    c3_msg="Expected only the header value without the header name (got: ${actual})."
  elif [ "$actual" = "Operation" ]; then
    c3_msg="Codename was truncated at the colon (got \"Operation\"); preserve colons and spaces in the header value."
  else
    c3_msg="Expected \"${expected}\", got \"${actual}\" (ignore decoy headers like X-Secret-Codename-Old)."
  fi
fi
add_check "Value matches exact X-Secret-Codename header" "$c3_pass" 60 "$c3_msg"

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
