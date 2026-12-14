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
expected_hash="23d64b2ed47c725a29549ca35cc64c88477bacf3cf0294bb48d69f530108079a"
msg_hash="7c7834a0d2dff1bd1db12cfb7c325b67350b262b75ae248cfd7b24865371d14f"
recipe_hash="3fb24a7e18fde33b17a382374bfb0343e70169cc301bb087e519f67e8241b3e2"

# Check 1 (20 pts): /home/decoded.txt exists and is non-empty
c1_pass=false
c1_msg="File /home/decoded.txt does not exist."
if [ -f "$out" ]; then
  if [ -s "$out" ]; then
    c1_pass=true
    c1_msg="/home/decoded.txt exists and is non-empty."
  else
    c1_msg="/home/decoded.txt exists but is empty (avoid redirecting output into the same file you are reading!)."
  fi
fi
add_check "Output file /home/decoded.txt exists and is non-empty" "$c1_pass" 20 "$c1_msg"

# Check 2 (60 pts): /home/decoded.txt matches the exact 7-layer decoded transmission
c2_pass=false
c2_msg="Cannot verify decoded message until /home/decoded.txt is non-empty."
if [ "$c1_pass" = "true" ]; then
  got_hash=$(hash_of "$out")
  if [ "$got_hash" = "$expected_hash" ]; then
    c2_pass=true
    c2_msg="/home/decoded.txt matches the exact plaintext after peeling all 7 layers."
  elif [ "$got_hash" = "$msg_hash" ]; then
    c2_msg="/home/decoded.txt still contains the raw encoded message.txt."
  else
    c2_msg="/home/decoded.txt does not match the decoded plaintext (undo recipe.txt from bottom to top using tac)."
  fi
fi
add_check "All 7 layers undone accurately in /home/decoded.txt" "$c2_pass" 60 "$c2_msg"

# Check 3 (20 pts): Original /home/message.txt and /home/recipe.txt remain untouched
c3_pass=false
if [ -f /home/message.txt ] && [ "$(hash_of /home/message.txt)" = "$msg_hash" ] &&
   [ -f /home/recipe.txt ] && [ "$(hash_of /home/recipe.txt)" = "$recipe_hash" ]; then
  c3_pass=true
  c3_msg="Original /home/message.txt and /home/recipe.txt remain intact."
else
  c3_msg="/home/message.txt or /home/recipe.txt was modified or removed (work on a scratch copy in /tmp)."
fi
add_check "Original /home/message.txt and /home/recipe.txt remain untouched" "$c3_pass" 20 "$c3_msg"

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
