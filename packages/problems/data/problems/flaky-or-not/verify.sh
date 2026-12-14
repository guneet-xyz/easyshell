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

hash_of() {
  sha256sum "$1" 2>/dev/null | awk '{print $1}'
}

out="/home/result.txt"
script="/home/flaky.sh"
state="/var/tmp/.flaky-attempts"
expected_out_hash="fffca6bea8fc7ce374c8ddac8ba8bf743e18fc7cd157d531d0703f448687ec11"
script_hash="f93ea1359d27653c70098fd5534f303a259d7c2c750b17c5758a6d1f980e102a"

# Check 1 (25 pts): /home/flaky.sh was retried until it succeeded (>= 6 attempts)
c1_pass=false
attempts=0
if [ -f "$state" ]; then
  attempts=$(cat "$state" 2>/dev/null | tr -cd '0-9')
  [ -n "$attempts" ] || attempts=0
fi
if [ "$attempts" -ge 6 ]; then
  c1_pass=true
  c1_msg="/home/flaky.sh was retried until it succeeded (${attempts} invocation(s))."
elif [ "$attempts" -gt 0 ]; then
  c1_msg="/home/flaky.sh was only invoked ${attempts} time(s); keep retrying in a loop until it exits with status 0."
else
  c1_msg="/home/flaky.sh has not been executed yet—run it in a retry loop until it exits with status 0."
fi
add_check "/home/flaky.sh was retried until exit status 0" "$c1_pass" 25 "$c1_msg"

# Check 2 (20 pts): /home/result.txt exists and is non-empty
c2_pass=false
c2_msg="File /home/result.txt does not exist."
if [ -f "$out" ]; then
  if [ -s "$out" ]; then
    c2_pass=true
    c2_msg="/home/result.txt exists and is non-empty."
  else
    c2_msg="/home/result.txt exists but is empty."
  fi
fi
add_check "Output file /home/result.txt exists and is non-empty" "$c2_pass" 20 "$c2_msg"

# Check 3 (40 pts): /home/result.txt contains ONLY the clean success token (no error/debug noise)
c3_pass=false
c3_msg="Create /home/result.txt by retrying ./flaky.sh first."
if [ "$c2_pass" = "true" ]; then
  if [ "$(hash_of "$out")" = "$expected_out_hash" ]; then
    c3_pass=true
    c3_msg="/home/result.txt contains the exact clean token from the successful run."
  elif grep -q "Attempt " "$out" 2>/dev/null; then
    c3_msg="/home/result.txt contains output from earlier failed attempts (use > instead of >> inside your loop so each retry overwrites)."
  elif grep -q "DEBUG:" "$out" 2>/dev/null; then
    c3_msg="Standard error (DEBUG line) leaked into /home/result.txt (silence stderr with 2>/dev/null instead of 2>&1)."
  else
    c3_msg="/home/result.txt does not match the exact stdout token from ./flaky.sh."
  fi
fi
add_check "/home/result.txt contains only the clean success token" "$c3_pass" 40 "$c3_msg"

# Check 4 (15 pts): /home/flaky.sh remains untouched
c4_pass=false
c4_msg="Script /home/flaky.sh was modified or removed."
if [ -f "$script" ] && [ "$(hash_of "$script")" = "$script_hash" ]; then
  c4_pass=true
  c4_msg="Script /home/flaky.sh remains completely intact."
fi
add_check "Script /home/flaky.sh remains untouched" "$c4_pass" 15 "$c4_msg"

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
