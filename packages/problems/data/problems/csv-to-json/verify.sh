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

out="/home/emails.json"
src="/home/clients.csv"
expected_src_sha="95ba627602d69f1f2ea6e512ca2cf16fe7850cc44081bf44b00427b99ff3c956"
expected_json='["john.doe@example.com","jane.smith@example.com","bob.jones@example.com","alice.brown@example.com","charlie.black@example.com","harry.potter@example.com","hermione.granger@example.com","ron.weasley@example.com","rocket.raccoon@example.com","groot@example.com","tony.stark@example.com","natasha.romanoff+ops@example.com"]'

# Check 1 (20 pts): Output file exists and is a valid JSON array
c1_pass=false
c1_msg="File /home/emails.json does not exist."
if [ -f "$out" ]; then
  if jq -e 'type == "array"' "$out" >/dev/null 2>&1; then
    c1_pass=true
    c1_msg="/home/emails.json exists and is a valid JSON array."
  elif jq -e . "$out" >/dev/null 2>&1; then
    c1_msg="/home/emails.json is valid JSON, but it must be a JSON array of email strings."
  else
    c1_msg="/home/emails.json is not valid JSON."
  fi
fi
add_check "Output file /home/emails.json exists and is a valid JSON array" "$c1_pass" 20 "$c1_msg"

# Check 2 (20 pts): Header skipped and all elements are non-empty strings
c2_pass=false
c2_msg="Cannot check array elements until /home/emails.json is a valid JSON array."
if [ "$c1_pass" = "true" ]; then
  if jq -e 'length > 0 and all(type == "string" and length > 0) and (contains(["email"]) | not)' "$out" >/dev/null 2>&1; then
    c2_pass=true
    c2_msg="Header row is skipped and every array element is a non-empty string."
  elif jq -e 'contains(["email"])' "$out" >/dev/null 2>&1; then
    c2_msg='Found the CSV header "email" inside /home/emails.json (skip line 1 with tail -n +2).'
  else
    c2_msg="/home/emails.json must be a non-empty array of email strings."
  fi
fi
add_check "CSV header is skipped and all elements are strings" "$c2_pass" 20 "$c2_msg"

# Check 3 (45 pts): Exact ordered array of all 12 client email addresses
c3_pass=false
c3_msg="Cannot verify email list until /home/emails.json is a valid JSON array."
if [ "$c1_pass" = "true" ]; then
  if jq -e --argjson exp "$expected_json" '. == $exp' "$out" >/dev/null 2>&1; then
    c3_pass=true
    c3_msg="All 12 client emails match /home/clients.csv in exact order."
  elif jq -e --argjson exp "$expected_json" '(sort) == ($exp | sort)' "$out" >/dev/null 2>&1; then
    c3_msg="All 12 emails are present, but row order does not match /home/clients.csv."
  else
    got_len=$(jq -r 'length' "$out" 2>/dev/null || printf '0')
    c3_msg="Email array does not match column 2 of /home/clients.csv (got ${got_len} items; expected 12)."
  fi
fi
add_check "All 12 client emails match /home/clients.csv in order" "$c3_pass" 45 "$c3_msg"

# Check 4 (15 pts): Original /home/clients.csv is intact
c4_pass=false
c4_msg="Original /home/clients.csv is missing."
if [ -f "$src" ]; then
  got_sha=$(sha256sum "$src" | awk '{print $1}')
  if [ "$got_sha" = "$expected_src_sha" ]; then
    c4_pass=true
    c4_msg="Original /home/clients.csv is intact."
  else
    c4_msg="Original /home/clients.csv was modified; leave input fixtures untouched."
  fi
fi
add_check "Original /home/clients.csv is preserved intact" "$c4_pass" 15 "$c4_msg"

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
