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

out="/home/decoded.txt"
src="/home/message.txt"
expected_src_sha="5b814eb82336459cc497e8402be257719ccc17c17c174436bb9e43dcd32f11ce"
expected_out_sha="3836513487dca7dcb7cdcfa1dc8f743dabf6419b0993fb52a82c44081f5a7671"

# Check 1 (15 pts): Output file exists and is non-empty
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

# Check 2 (25 pts): Line order and character order are both reversed (and blank lines kept)
c2_pass=false
c2_msg="Cannot check reversal until /home/decoded.txt is non-empty."
if [ "$c1_pass" = "true" ]; then
  first_line=$(sed -n '1p' "$out")
  got_lines=$(wc -l < "$out" | tr -d ' ')
  if [ "$first_line" != "URGENT: the eagle has landed." ]; then
    c2_msg="First line is not decoded properly (expected 'URGENT: the eagle has landed.', got: '${first_line}'). Remember to reverse BOTH line order (tac) and characters (rev)."
  elif [ "$got_lines" -ne 20 ]; then
    c2_msg="Expected 20 lines (including blank lines), found ${got_lines}."
  else
    c2_pass=true
    c2_msg="Line count (20) and opening line are decoded properly."
  fi
fi
add_check "Both line order and character order are reversed with blank lines preserved" "$c2_pass" 25 "$c2_msg"

# Check 3 (45 pts): Exact decoded message matches byte-for-byte
c3_pass=false
c3_msg="Cannot verify full decoded message until /home/decoded.txt is non-empty."
if [ "$c1_pass" = "true" ]; then
  got_out_sha=$(sha256sum "$out" | awk '{print $1}')
  if [ "$got_out_sha" = "$expected_out_sha" ]; then
    c3_pass=true
    c3_msg="/home/decoded.txt matches the exact decoded spy transmission."
  else
    c3_msg="/home/decoded.txt does not match the exact decoded message from /home/message.txt."
  fi
fi
add_check "Decoded message matches expected text byte-for-byte" "$c3_pass" 45 "$c3_msg"

# Check 4 (15 pts): Original /home/message.txt is intact
c4_pass=false
c4_msg="Original /home/message.txt is missing."
if [ -f "$src" ]; then
  got_sha=$(sha256sum "$src" | awk '{print $1}')
  if [ "$got_sha" = "$expected_src_sha" ]; then
    c4_pass=true
    c4_msg="Original /home/message.txt is intact."
  else
    c4_msg="Original /home/message.txt was modified; leave input fixtures untouched."
  fi
fi
add_check "Original /home/message.txt is preserved intact" "$c4_pass" 15 "$c4_msg"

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
