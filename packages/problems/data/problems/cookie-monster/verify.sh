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

out="/home/welcome.txt"
src="/home/login.txt"
expected_src_sha="5451d0ca0fc9535e003e0418a0f139c161dcd8727b77c62679d8decf0d4a254d"
expected_welcome="Welcome back, Grandma! Your recipe post went viral. Again."

# Check 1 (20 pts): /home/welcome.txt exists and contains non-null plain text
c1_pass=false
c1_msg="File /home/welcome.txt does not exist."
actual=""
if [ -f "$out" ]; then
  if [ ! -s "$out" ]; then
    c1_msg="/home/welcome.txt exists but is empty."
  else
    actual=$(cat "$out")
    first_char=$(head -c 1 "$out")
    if [ "$actual" = "null" ]; then
      c1_msg="/home/welcome.txt contains \"null\" (/dashboard returned 401; log in with --data-urlencode, save the cookie with -c, and send it with -b)."
    elif [ "$first_char" = "{" ] || [ "$first_char" = '"' ]; then
      c1_msg="/home/welcome.txt contains raw JSON or quotes (use jq -r .welcome)."
    else
      c1_pass=true
      c1_msg="/home/welcome.txt exists and contains plain text."
    fi
  fi
fi
add_check "Output /home/welcome.txt exists and contains plain text" "$c1_pass" 20 "$c1_msg"

# Check 2 (65 pts): Welcome message matches the authenticated /dashboard response
c2_pass=false
c2_msg="Cannot verify welcome message until /home/welcome.txt contains plain text."
if [ "$c1_pass" = "true" ]; then
  if [ "$actual" = "$expected_welcome" ]; then
    c2_pass=true
    c2_msg="Welcome message in /home/welcome.txt matches GET /dashboard exactly."
  else
    c2_msg="/home/welcome.txt does not match the dashboard welcome message (make sure login password is form-encoded and the session cookie is sent to /dashboard)."
  fi
fi
add_check "Welcome message matches authenticated GET /dashboard" "$c2_pass" 65 "$c2_msg"

# Check 3 (15 pts): Original /home/login.txt is preserved intact
c3_pass=false
c3_msg="Original /home/login.txt is missing."
if [ -f "$src" ]; then
  got_src_sha=$(sha256sum "$src" | awk '{print $1}')
  if [ "$got_src_sha" = "$expected_src_sha" ]; then
    c3_pass=true
    c3_msg="Original /home/login.txt is intact."
  else
    c3_msg="Original /home/login.txt was modified; leave input fixtures untouched."
  fi
fi
add_check "Original /home/login.txt is preserved intact" "$c3_pass" 15 "$c3_msg"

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
