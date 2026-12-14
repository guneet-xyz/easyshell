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

out="/home/clients.json"
src="/home/clients.csv"
expected_src_sha="95ba627602d69f1f2ea6e512ca2cf16fe7850cc44081bf44b00427b99ff3c956"
expected_json='[{"id":1,"email":"john.doe@example.com","name":"John Doe"},{"id":2,"email":"jane.smith@example.com","name":"Jane Smith"},{"id":3,"email":"bob.jones@example.com","name":"Bob Jones"},{"id":4,"email":"alice.brown@example.com","name":"Alice Brown"},{"id":5,"email":"charlie.black@example.com","name":"Charlie Black"},{"id":101,"email":"harry.potter@example.com","name":"Harry Potter"},{"id":102,"email":"hermione.granger@example.com","name":"Hermione Granger"},{"id":103,"email":"ron.weasley@example.com","name":"Ron Weasley"},{"id":201,"email":"rocket.raccoon@example.com","name":"Rocket Raccoon"},{"id":202,"email":"groot@example.com","name":"Groot"},{"id":203,"email":"tony.stark@example.com","name":"Tony Stark"},{"id":204,"email":"natasha.romanoff+ops@example.com","name":"Natasha Romanoff"}]'

# Check 1 (15 pts): Output file exists and is a valid JSON array of objects
c1_pass=false
c1_msg="File /home/clients.json does not exist."
if [ -f "$out" ]; then
  if jq -e 'type == "array" and length > 0 and all(type == "object")' "$out" >/dev/null 2>&1; then
    c1_pass=true
    c1_msg="/home/clients.json exists and is a valid JSON array of objects."
  elif jq -e . "$out" >/dev/null 2>&1; then
    c1_msg="/home/clients.json is valid JSON, but it must be a non-empty JSON array of objects."
  else
    c1_msg="/home/clients.json is not valid JSON."
  fi
fi
add_check "Output file /home/clients.json exists and is a JSON array of objects" "$c1_pass" 15 "$c1_msg"

# Check 2 (25 pts): Every object has exact keys and types (numeric id, string email & name)
c2_pass=false
c2_msg="Cannot validate object schema until /home/clients.json is a JSON array of objects."
if [ "$c1_pass" = "true" ]; then
  if jq -e 'all(keys == ["email","id","name"] and (.id | type == "number") and (.email | type == "string") and (.name | type == "string"))' "$out" >/dev/null 2>&1; then
    c2_pass=true
    c2_msg="Every object has numeric id and string email and name fields with no extra keys."
  elif jq -e 'any(.id | type == "string")' "$out" >/dev/null 2>&1; then
    c2_msg="Found string id values; convert id to a JSON number (e.g. with tonumber)."
  else
    c2_msg="Every object must contain only keys id (number), email (string), and name (string)."
  fi
fi
add_check "Every object has numeric id and string email & name fields" "$c2_pass" 25 "$c2_msg"

# Check 3 (45 pts): Semantic equality of all 12 client records in exact CSV order
c3_pass=false
c3_msg="Cannot verify client records until /home/clients.json is a JSON array of objects."
if [ "$c1_pass" = "true" ]; then
  if jq -e --argjson exp "$expected_json" '. == $exp' "$out" >/dev/null 2>&1; then
    c3_pass=true
    c3_msg="All 12 client objects match /home/clients.csv in exact order."
  elif jq -e --argjson exp "$expected_json" '(sort_by(.id)) == ($exp | sort_by(.id))' "$out" >/dev/null 2>&1; then
    c3_msg="All 12 client records match, but array order does not match /home/clients.csv."
  else
    got_len=$(jq -r 'length' "$out" 2>/dev/null || printf '0')
    c3_msg="Client records do not match /home/clients.csv (found ${got_len} objects; expected 12 with header skipped)."
  fi
fi
add_check "All 12 client objects match /home/clients.csv in order" "$c3_pass" 45 "$c3_msg"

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
