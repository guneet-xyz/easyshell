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

out="/home/counts.json"
src="/home/messages.json"
expected_src_sha="81264d755fc64fc7b4351f6819bba693b33dd6495c1d9cdb96746bb3e8285711"
expected_json='{"Dave":10,"Dave_Backup":4,"Grandma":4,"Kevin":1,"Marco":3,"Priya":4,"Zoe":4}'

# Check 1 (20 pts): Output file exists and is a valid JSON object
c1_pass=false
c1_msg="File /home/counts.json does not exist."
if [ -f "$out" ]; then
  if jq -e 'type == "object"' "$out" >/dev/null 2>&1; then
    c1_pass=true
    c1_msg="/home/counts.json exists and is a valid JSON object."
  elif jq -e . "$out" >/dev/null 2>&1; then
    c1_msg="/home/counts.json is valid JSON, but it must be a JSON object mapping users to counts."
  else
    c1_msg="/home/counts.json is not valid JSON."
  fi
fi
add_check "Output file /home/counts.json exists and is a valid JSON object" "$c1_pass" 20 "$c1_msg"

# Check 2 (45 pts): Semantic equality of all user message counts
c2_pass=false
c2_msg="Cannot verify message counts until /home/counts.json is a valid JSON object."
if [ "$c1_pass" = "true" ]; then
  if jq -e --argjson exp "$expected_json" '. == $exp' "$out" >/dev/null 2>&1; then
    c2_pass=true
    c2_msg="All 7 user message counts match /home/messages.json exactly."
  else
    got_keys=$(jq -r 'length' "$out" 2>/dev/null || printf '0')
    c2_msg="User counts do not match expected values (found ${got_keys} key(s); expected 7 exact usernames including Dave and Dave_Backup separately)."
  fi
fi
add_check "All user message counts match /home/messages.json" "$c2_pass" 45 "$c2_msg"

# Check 3 (20 pts): Object keys are sorted alphabetically
c3_pass=false
c3_msg="Cannot check key ordering until user message counts match."
if [ "$c2_pass" = "true" ]; then
  if jq -e --argjson exp "$expected_json" 'keys_unsorted == ($exp | keys)' "$out" >/dev/null 2>&1; then
    c3_pass=true
    c3_msg="Object keys in /home/counts.json are sorted alphabetically."
  else
    c3_msg="Counts are correct, but keys are not sorted alphabetically (use jq -S or group_by(.user))."
  fi
fi
add_check "Object keys in /home/counts.json are sorted alphabetically" "$c3_pass" 20 "$c3_msg"

# Check 4 (15 pts): Original /home/messages.json is intact
c4_pass=false
c4_msg="Original /home/messages.json is missing."
if [ -f "$src" ]; then
  got_sha=$(sha256sum "$src" | awk '{print $1}')
  if [ "$got_sha" = "$expected_src_sha" ]; then
    c4_pass=true
    c4_msg="Original /home/messages.json is intact."
  else
    c4_msg="Original /home/messages.json was modified; leave input fixtures untouched."
  fi
fi
add_check "Original /home/messages.json is preserved intact" "$c4_pass" 15 "$c4_msg"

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
