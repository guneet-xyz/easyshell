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

out="/home/decoded.txt"
expected_hash="f3f7d332ecb68d00339b7b7d8be474dad64772d4381871b32f71b4c6ef751824"
orig_hash="b2f4cdb4b45f44fb2bb00bc608b4fe3efd7fb726a80cf71909ee4fdf3d8df4e5"

# Check 1 (15 pts): /home/decoded.txt exists and is non-empty
c1_pass=false
c1_msg="File /home/decoded.txt does not exist."
if [ -f "$out" ]; then
  if [ -s "$out" ]; then
    c1_pass=true
    c1_msg="/home/decoded.txt exists and is non-empty."
  else
    c1_msg="/home/decoded.txt exists but is empty."
  fi
fi
add_check "Output file /home/decoded.txt exists and is non-empty" "$c1_pass" 15 "$c1_msg"

# Check 2 (25 pts): Single candidate (8 lines) whose last line ends with CROUTONS!
c2_pass=false
c2_msg="Cannot check signature until /home/decoded.txt is non-empty."
if [ "$c1_pass" = "true" ]; then
  line_count=$(wc -l < "$out" | tr -d ' ')
  last_line=$(tail -n 1 "$out")
  if [ "$line_count" -ne 8 ]; then
    c2_msg="/home/decoded.txt has ${line_count} lines instead of 8 (check only the last line with tail -n 1 so decoy shifts aren't also written)."
  elif printf '%s\n' "$last_line" | grep -q 'CROUTONS!$'; then
    c2_pass=true
    c2_msg="/home/decoded.txt has 8 lines and its last line ends with Chef Julius's CROUTONS! signature."
  else
    c2_msg="The last line of /home/decoded.txt does not end with 'CROUTONS!' (watch out for the middle-line CROUTONS! decoy under a wrong shift)."
  fi
fi
add_check "Single 8-line note whose final line ends with CROUTONS!" "$c2_pass" 25 "$c2_msg"

# Check 3 (45 pts): Full decrypted note matches exact plaintext SHA-256
c3_pass=false
c3_msg="Cannot verify decrypted plaintext until /home/decoded.txt is non-empty."
if [ "$c1_pass" = "true" ]; then
  got_hash=$(hash_of "$out")
  if [ "$got_hash" = "$expected_hash" ]; then
    c3_pass=true
    c3_msg="/home/decoded.txt matches Chef Julius's exact decrypted recipe note."
  else
    c3_msg="/home/decoded.txt does not match the exact decrypted note (preserve case, digits, punctuation, and line breaks)."
  fi
fi
add_check "Decrypted note in /home/decoded.txt matches exact plaintext" "$c3_pass" 45 "$c3_msg"

# Check 4 (15 pts): Original /home/note.txt remains untouched
c4_pass=false
if [ -f /home/note.txt ] && [ "$(hash_of /home/note.txt)" = "$orig_hash" ]; then
  c4_pass=true
  c4_msg="Original /home/note.txt remains intact."
else
  c4_msg="Original /home/note.txt was removed or modified."
fi
add_check "Original /home/note.txt remains untouched" "$c4_pass" 15 "$c4_msg"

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
