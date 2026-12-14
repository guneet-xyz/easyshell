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

out="/home/treasure.txt"
src="/home/creds.txt"
expected_src_sha="6f72f3876d787b757a55fe50f5c0d94ae3c6383f040767acc0d8c345b9e093bf"
expected_creds="Grandpa Joe:open:sesame! (don't tell Grandma)"

# Check 1 (20 pts): /home/treasure.txt exists and contains non-null plain text
c1_pass=false
c1_msg="File /home/treasure.txt does not exist."
actual=""
if [ -f "$out" ]; then
  if [ ! -s "$out" ]; then
    c1_msg="/home/treasure.txt exists but is empty."
  else
    actual=$(cat "$out")
    first_char=$(head -c 1 "$out")
    if [ "$actual" = "null" ]; then
      c1_msg="/home/treasure.txt contains \"null\" (the vault returned 401 Unauthorized; check Basic Auth quoting and colons in password)."
    elif [ "$first_char" = "{" ] || [ "$first_char" = '"' ]; then
      c1_msg="/home/treasure.txt contains raw JSON or quotes (use jq -r .treasure)."
    else
      c1_pass=true
      c1_msg="/home/treasure.txt exists and contains plain text."
    fi
  fi
fi
add_check "Output /home/treasure.txt exists and contains plain text" "$c1_pass" 20 "$c1_msg"

# Check 2 (65 pts): Treasure matches live authenticated GET /vault response
c2_pass=false
c2_msg="Cannot verify treasure until /home/treasure.txt contains plain text."
if [ "$c1_pass" = "true" ]; then
  expected_treasure=$(curl -sf -u "$expected_creds" http://localhost:4000/vault 2>/dev/null | jq -r '.treasure // ""' 2>/dev/null || true)
  if [ -n "$expected_treasure" ] && [ "$actual" = "$expected_treasure" ]; then
    c2_pass=true
    c2_msg="Treasure in /home/treasure.txt matches Grandpa's vault exactly."
  elif [ -z "$expected_treasure" ]; then
    c2_msg="Could not reach http://localhost:4000/vault to verify treasure."
  else
    c2_msg="/home/treasure.txt does not match the treasure returned by http://localhost:4000/vault."
  fi
fi
add_check "Treasure matches authenticated GET /vault response" "$c2_pass" 65 "$c2_msg"

# Check 3 (15 pts): Original /home/creds.txt is preserved intact
c3_pass=false
c3_msg="Original /home/creds.txt is missing."
if [ -f "$src" ]; then
  got_src_sha=$(sha256sum "$src" | awk '{print $1}')
  if [ "$got_src_sha" = "$expected_src_sha" ]; then
    c3_pass=true
    c3_msg="Original /home/creds.txt is intact."
  else
    c3_msg="Original /home/creds.txt was modified; leave input fixtures untouched."
  fi
fi
add_check "Original /home/creds.txt is preserved intact" "$c3_pass" 15 "$c3_msg"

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
