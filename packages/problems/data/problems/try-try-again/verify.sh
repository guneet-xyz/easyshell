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

out="/home/fortune.txt"
expected_fortune='Your fortune: Melon Usk will follow you back. Run.
(Persistence pays off, unlike the free tier.)'

# Check 1 (20 pts): /home/fortune.txt exists and is non-empty
c1_pass=false
c1_msg="File /home/fortune.txt does not exist."
if [ -f "$out" ]; then
  if [ -s "$out" ]; then
    c1_pass=true
    c1_msg="/home/fortune.txt exists and is non-empty."
  else
    c1_msg="/home/fortune.txt exists but is empty."
  fi
fi
add_check "Output /home/fortune.txt exists and is non-empty" "$c1_pass" 20 "$c1_msg"

# Check 2 (20 pts): /home/fortune.txt contains no 503 error response bodies
c2_pass=false
c2_msg="Cannot check for 503 error text until /home/fortune.txt exists and is non-empty."
if [ "$c1_pass" = "true" ]; then
  if grep -Eq 'a 503 is in your future|you will try again|Also, this is an error' "$out"; then
    c2_msg="/home/fortune.txt contains a 503 error body; retry based on HTTP status code (use curl -sf, not body grepping)."
  else
    c2_pass=true
    c2_msg="/home/fortune.txt contains no 503 error response bodies."
  fi
fi
add_check "No 503 error bodies saved in /home/fortune.txt" "$c2_pass" 20 "$c2_msg"

# Check 3 (60 pts): /home/fortune.txt matches the exact 200 OK fortune
c3_pass=false
c3_msg="Cannot verify fortune text until /home/fortune.txt is free of 503 error bodies."
if [ "$c1_pass" = "true" ] && [ "$c2_pass" = "true" ]; then
  actual=$(cat "$out")
  if [ "$actual" = "$expected_fortune" ]; then
    c3_pass=true
    c3_msg="/home/fortune.txt matches the exact 200 OK fortune from http://localhost:4000/fortune."
  else
    c3_msg="/home/fortune.txt does not match the exact 200 OK fortune returned by http://localhost:4000/fortune."
  fi
fi
add_check "Fortune in /home/fortune.txt matches 200 OK response exactly" "$c3_pass" 60 "$c3_msg"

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
