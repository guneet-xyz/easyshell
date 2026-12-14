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

out="/home/map.txt"
expected_hash="6f300da0bf46619a163fb516a9f719b0a7874a5cc81819a3f2a542c4270894f7"
orig_hash="5d9b59a94f7cc510a7f7752f113ca0576d0856ebf9b90e7ec0709a954b954d90"

# Check 1 (20 pts): /home/map.txt exists and is non-empty
c1_pass=false
c1_msg="File /home/map.txt does not exist."
if [ -f "$out" ]; then
  if [ -s "$out" ]; then
    c1_pass=true
    c1_msg="/home/map.txt exists and is non-empty."
  else
    c1_msg="/home/map.txt exists but is empty (did you forget -p on xxd -r -p?)."
  fi
fi
add_check "Output file /home/map.txt exists and is non-empty" "$c1_pass" 20 "$c1_msg"

# Check 2 (60 pts): /home/map.txt matches the exact decoded UTF-8 treasure map
c2_pass=false
c2_msg="Cannot verify decoded map until /home/map.txt is non-empty."
if [ "$c1_pass" = "true" ]; then
  got_hash=$(hash_of "$out")
  if [ "$got_hash" = "$expected_hash" ]; then
    c2_pass=true
    c2_msg="/home/map.txt matches Captain Shellbeard's decoded treasure map byte-for-byte."
  elif head -n 1 "$out" | grep -q '^00000000:' 2>/dev/null; then
    c2_msg="/home/map.txt looks like a formatted hex dump (pass -r -p to xxd to decode plain hex)."
  elif [ "$got_hash" = "$orig_hash" ]; then
    c2_msg="/home/map.txt still contains the raw hex digits from map.hex."
  else
    c2_msg="/home/map.txt does not match the exact decoded treasure map (handle mixed upper/lower hex, line wraps, and UTF-8 bytes)."
  fi
fi
add_check "Decoded directions in /home/map.txt match exact plaintext" "$c2_pass" 60 "$c2_msg"

# Check 3 (20 pts): Original /home/map.hex remains untouched
c3_pass=false
if [ -f /home/map.hex ] && [ "$(hash_of /home/map.hex)" = "$orig_hash" ]; then
  c3_pass=true
  c3_msg="Original /home/map.hex remains intact."
else
  c3_msg="Original /home/map.hex was removed or modified."
fi
add_check "Original /home/map.hex remains untouched" "$c3_pass" 20 "$c3_msg"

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
