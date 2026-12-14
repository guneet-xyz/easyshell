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

out="/home/greeting.txt"
expected_hash="c98c24b677eff44860afea6f493bbaec5bb1c4cbb209c6fc2bbb47f66ff2ad31"
welcome_hash="d426f11d9c9fee5229070925242aca01d634b1962bfc98a560674755be7e42aa"

# Check 1 (25 pts): /home/greeting.txt exists and is non-empty
c1_pass=false
c1_msg="File /home/greeting.txt does not exist yet. Try: echo \"Hello, World!\" > greeting.txt"
if [ -f "$out" ]; then
  if [ -s "$out" ]; then
    c1_pass=true
    c1_msg="/home/greeting.txt exists and is non-empty."
  else
    c1_msg="/home/greeting.txt exists but is empty."
  fi
fi
add_check "File /home/greeting.txt exists and is non-empty" "$c1_pass" 25 "$c1_msg"

# Check 2 (55 pts): /home/greeting.txt contains exact "Hello, World!" with trailing newline
c2_pass=false
c2_msg="Create /home/greeting.txt before checking its contents."
if [ "$c1_pass" = "true" ]; then
  got_hash=$(hash_of "$out")
  if [ "$got_hash" = "$expected_hash" ]; then
    c2_pass=true
    c2_msg="/home/greeting.txt contains the exact greeting \"Hello, World!\"."
  else
    first_line=$(head -n 1 "$out" 2>/dev/null || true)
    line_count=$(wc -l < "$out" | tr -d ' ')
    if [ "$first_line" = "Hello, World!" ] && [ "$line_count" -eq 0 ]; then
      c2_msg="/home/greeting.txt is missing a trailing newline (use echo \"Hello, World!\" > greeting.txt)."
    elif [ "$first_line" = "Hello, World!" ] && [ "$line_count" -gt 1 ]; then
      c2_msg="/home/greeting.txt has ${line_count} lines; it should contain only \"Hello, World!\"."
    else
      c2_msg="Expected exact text \"Hello, World!\" (check capitalization, comma, space, and exclamation mark)."
    fi
  fi
fi
add_check "/home/greeting.txt matches \"Hello, World!\" exactly" "$c2_pass" 55 "$c2_msg"

# Check 3 (20 pts): Welcome file /home/hello-there.txt remains untouched
c3_pass=false
c3_msg="Existing file /home/hello-there.txt was modified or removed."
if [ -f /home/hello-there.txt ] && [ "$(hash_of /home/hello-there.txt)" = "$welcome_hash" ]; then
  c3_pass=true
  c3_msg="Existing file /home/hello-there.txt remains untouched."
fi
add_check "Existing file /home/hello-there.txt remains untouched" "$c3_pass" 20 "$c3_msg"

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
