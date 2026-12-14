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

notes="/home/notes.txt"
out="/home/transcript.txt"
expected_hash="4b63e5e6733ec89a62332718510e73a9708af5dc6ced4083fef71e3eb156e6fe"

# Check 1 (25 pts): /home/transcript.txt exists and is non-empty
c1_pass=false
c1_msg="File /home/transcript.txt does not exist. Try: cat notes.txt > transcript.txt"
if [ -f "$out" ]; then
  if [ -s "$out" ]; then
    c1_pass=true
    c1_msg="/home/transcript.txt exists and is non-empty."
  else
    c1_msg="/home/transcript.txt exists but is empty."
  fi
fi
add_check "File /home/transcript.txt exists and is non-empty" "$c1_pass" 25 "$c1_msg"

# Check 2 (50 pts): /home/transcript.txt matches /home/notes.txt byte-for-byte
c2_pass=false
c2_msg="Create /home/transcript.txt before verifying its contents."
if [ "$c1_pass" = "true" ]; then
  got_hash=$(hash_of "$out")
  if [ "$got_hash" = "$expected_hash" ]; then
    c2_pass=true
    c2_msg="/home/transcript.txt matches /home/notes.txt byte-for-byte."
  else
    got_text=$(cat "$out" 2>/dev/null || true)
    if [ "$got_text" = "notes.txt" ] || [ "$got_text" = "/home/notes.txt" ]; then
      c2_msg="/home/transcript.txt contains the filename instead of the file's contents (use cat, not echo)."
    else
      got_lines=$(wc -l < "$out" | tr -d ' ')
      c2_msg="/home/transcript.txt differs from /home/notes.txt (got ${got_lines} lines; expected exact byte-for-byte match)."
    fi
  fi
fi
add_check "/home/transcript.txt matches /home/notes.txt byte-for-byte" "$c2_pass" 50 "$c2_msg"

# Check 3 (25 pts): Original /home/notes.txt remains untouched
c3_pass=false
c3_msg="Original file /home/notes.txt is missing or was modified (read it with cat instead of moving it)."
if [ -f "$notes" ] && [ "$(hash_of "$notes")" = "$expected_hash" ]; then
  c3_pass=true
  c3_msg="Original /home/notes.txt remains completely intact."
fi
add_check "Original /home/notes.txt remains intact" "$c3_pass" 25 "$c3_msg"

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
