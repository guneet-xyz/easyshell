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
expected_hash="32aac25814180e05421091a14b0420bdd8809678273ac787e4c3d1047057c807"
orig_hash="400fa6f712dfc74d1382b8f796b0334e74163ff7f5594edc6c649b4870f9896c"

# Check 1 (20 pts): /home/decoded.txt exists and is non-empty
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
add_check "Output file /home/decoded.txt exists and is non-empty" "$c1_pass" 20 "$c1_msg"

# Check 2 (60 pts): /home/decoded.txt matches the exact decoded UTF-8 postcard
c2_pass=false
c2_msg="Cannot verify decoded message until /home/decoded.txt is non-empty."
if [ "$c1_pass" = "true" ]; then
  got_hash=$(hash_of "$out")
  if [ "$got_hash" = "$expected_hash" ]; then
    c2_pass=true
    c2_msg="/home/decoded.txt matches Gerald's decoded Tokyo postcard byte-for-byte."
  elif [ "$got_hash" = "$orig_hash" ]; then
    c2_msg="/home/decoded.txt still contains the raw Base64 text (decode it with base64 -d)."
  elif head -n 1 "$out" | grep -q '^U0dWc2JH' 2>/dev/null; then
    c2_msg="/home/decoded.txt appears to be double-encoded (pass -d to base64 to decode instead of encode)."
  else
    c2_msg="/home/decoded.txt does not match the exact decoded postcard (preserve all line breaks and UTF-8 emoji)."
  fi
fi
add_check "Decoded message in /home/decoded.txt matches exact plaintext" "$c2_pass" 60 "$c2_msg"

# Check 3 (20 pts): Original /home/postcard.txt remains untouched
c3_pass=false
if [ -f /home/postcard.txt ] && [ "$(hash_of /home/postcard.txt)" = "$orig_hash" ]; then
  c3_pass=true
  c3_msg="Original /home/postcard.txt remains intact."
else
  c3_msg="Original /home/postcard.txt was removed or modified."
fi
add_check "Original /home/postcard.txt remains untouched" "$c3_pass" 20 "$c3_msg"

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
