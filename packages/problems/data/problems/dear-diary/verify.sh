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

diary="/home/diary.txt"
expected_hash="b493026d8b89ac105746fab492b91e13803b1fb701c0ee1069e8952f1c2315fd"
old_hash="f8a27271eecbf6f30c50db061b045c1c5d354838f0f7251c25f15edc5aee2217"
grocery_hash="4785065c1a9cb3a844db8881892963b955855d3a392cf9bc72f2bc0280342637"

# Check 1 (25 pts): /home/diary.txt exists and has been updated
c1_pass=false
c1_msg="File /home/diary.txt does not exist."
if [ -f "$diary" ]; then
  if [ ! -s "$diary" ]; then
    c1_msg="/home/diary.txt exists but is empty."
  elif [ "$(hash_of "$diary")" = "$old_hash" ]; then
    c1_msg="/home/diary.txt still contains the untouched old Kevin poetry."
  else
    c1_pass=true
    c1_msg="/home/diary.txt exists and has been updated."
  fi
fi
add_check "/home/diary.txt exists and was updated" "$c1_pass" 25 "$c1_msg"

# Check 2 (50 pts): /home/diary.txt contains ONLY the exact entry (old poetry completely replaced)
c2_pass=false
c2_msg="Update /home/diary.txt with today's entry using >."
if [ "$c1_pass" = "true" ]; then
  if [ "$(hash_of "$diary")" = "$expected_hash" ]; then
    c2_pass=true
    c2_msg="/home/diary.txt contains only today's exact entry—the old poetry is gone forever."
  elif grep -q "Kevin" "$diary" 2>/dev/null; then
    c2_msg="Old Kevin poetry is still inside /home/diary.txt! Use single > (not >>) to overwrite the file completely."
  else
    line_count=$(wc -l < "$diary" | tr -d ' ')
    c2_msg="/home/diary.txt does not match \"Dear Diary, today I learned redirection.\" (got ${line_count} line(s); check exact spelling, punctuation, and trailing newline)."
  fi
fi
add_check "/home/diary.txt matches today's entry byte-for-byte" "$c2_pass" 50 "$c2_msg"

# Check 3 (25 pts): Sibling file /home/grocery-list.txt remains untouched
c3_pass=false
c3_msg="Sibling file /home/grocery-list.txt was modified or removed."
if [ -f /home/grocery-list.txt ] && [ "$(hash_of /home/grocery-list.txt)" = "$grocery_hash" ]; then
  c3_pass=true
  c3_msg="Sibling file /home/grocery-list.txt remains completely intact."
fi
add_check "Sibling file /home/grocery-list.txt remains untouched" "$c3_pass" 25 "$c3_msg"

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
