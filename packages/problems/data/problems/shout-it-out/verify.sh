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

out="/home/shouted.txt"
src="/home/announcement.txt"
expected_src_sha="daf8f3f3b8287aecfdb46b5b1a032c164602cea9360b93416cbf80adcaed16dc"
expected_out_sha="26b74e0dadfd435ec80a9605e3a92dd47ada800220642ae0fddc0640a6c58e9d"

# Check 1 (15 pts): Output file exists and is non-empty
c1_pass=false
c1_msg="File /home/shouted.txt does not exist."
if [ -f "$out" ]; then
  if [ -s "$out" ]; then
    c1_pass=true
    c1_msg="/home/shouted.txt exists and is non-empty."
  else
    c1_msg="/home/shouted.txt exists but is empty."
  fi
fi
add_check "Output file /home/shouted.txt exists and is non-empty" "$c1_pass" 15 "$c1_msg"

# Check 2 (25 pts): No lowercase ASCII letters remain
c2_pass=false
c2_msg="Cannot check letter case until /home/shouted.txt is non-empty."
if [ "$c1_pass" = "true" ]; then
  if grep -q '[a-z]' "$out"; then
    c2_msg="/home/shouted.txt still contains lowercase ASCII letters (a-z)."
  else
    c2_pass=true
    c2_msg="No lowercase ASCII letters remain in /home/shouted.txt."
  fi
fi
add_check "No lowercase ASCII letters remain in /home/shouted.txt" "$c2_pass" 25 "$c2_msg"

# Check 3 (45 pts): Exact uppercased content preserved (blank lines, digits, punctuation, emoji)
c3_pass=false
c3_msg="Cannot verify exact output until /home/shouted.txt is non-empty."
if [ "$c1_pass" = "true" ]; then
  got_out_sha=$(sha256sum "$out" | awk '{print $1}')
  if [ "$got_out_sha" = "$expected_out_sha" ]; then
    c3_pass=true
    c3_msg="/home/shouted.txt matches the exact expected uppercase announcement (blank lines, punctuation, and emoji preserved)."
  else
    got_lines=$(wc -l < "$out" | tr -d ' ')
    if [ "$got_lines" -ne 21 ]; then
      c3_msg="Expected 21 lines (including blank lines), found ${got_lines}."
    else
      c3_msg="/home/shouted.txt does not match the exact uppercased contents of /home/announcement.txt."
    fi
  fi
fi
add_check "Uppercased output matches /home/announcement.txt verbatim" "$c3_pass" 45 "$c3_msg"

# Check 4 (15 pts): Original /home/announcement.txt is intact
c4_pass=false
c4_msg="Original /home/announcement.txt is missing."
if [ -f "$src" ]; then
  got_sha=$(sha256sum "$src" | awk '{print $1}')
  if [ "$got_sha" = "$expected_src_sha" ]; then
    c4_pass=true
    c4_msg="Original /home/announcement.txt is intact."
  else
    c4_msg="Original /home/announcement.txt was modified; leave input fixtures untouched."
  fi
fi
add_check "Original /home/announcement.txt is preserved intact" "$c4_pass" 15 "$c4_msg"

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
