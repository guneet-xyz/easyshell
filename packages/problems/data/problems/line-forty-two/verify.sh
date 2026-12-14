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

out="/home/answer.txt"
src="/home/guide.txt"
expected_src_sha="b111ea64c7026e34126e52c0f658c9f4d7d1c48625388766b6bdaa2dcad0a0c2"
expected_line="    So long, and thanks for all the fish.   (answer: 42)"

# Check 1 (20 pts): Output file exists and contains a single line
c1_pass=false
c1_msg="File /home/answer.txt does not exist."
if [ -f "$out" ]; then
  if [ ! -s "$out" ]; then
    c1_msg="/home/answer.txt exists but is empty."
  else
    line_count=$(wc -l < "$out" | tr -d ' ')
    # Handle single line without trailing newline gracefully for Check 1
    nonempty_lines=$(awk 'END { print NR }' "$out")
    if [ "$nonempty_lines" -eq 1 ]; then
      c1_pass=true
      c1_msg="/home/answer.txt exists and contains exactly 1 line."
    else
      c1_msg="/home/answer.txt must contain exactly 1 line (found ${nonempty_lines} lines)."
    fi
  fi
fi
add_check "Output file /home/answer.txt exists and contains exactly 1 line" "$c1_pass" 20 "$c1_msg"

# Check 2 (65 pts): Line 42 matches verbatim including leading and internal spaces
c2_pass=false
c2_msg="Cannot verify line 42 until /home/answer.txt contains 1 line."
if [ "$c1_pass" = "true" ]; then
  got_line=$(sed -n '1p' "$out")
  if [ "$got_line" = "$expected_line" ]; then
    c2_pass=true
    c2_msg="Line 42 matches verbatim (leading and internal spaces preserved)."
  else
    trimmed_got=$(printf '%s' "$got_line" | sed 's/^ *//; s/  */ /g')
    trimmed_exp=$(printf '%s' "$expected_line" | sed 's/^ *//; s/  */ /g')
    if [ "$trimmed_got" = "$trimmed_exp" ]; then
      c2_msg="Right text, but whitespace was altered—preserve exact leading and internal spaces on line 42."
    else
      c2_msg="Extracted line does not match line 42 of /home/guide.txt (got: ${got_line})."
    fi
  fi
fi
add_check "Content matches line 42 of /home/guide.txt verbatim" "$c2_pass" 65 "$c2_msg"

# Check 3 (15 pts): Original /home/guide.txt is intact
c3_pass=false
c3_msg="Original /home/guide.txt is missing."
if [ -f "$src" ]; then
  got_sha=$(sha256sum "$src" | awk '{print $1}')
  if [ "$got_sha" = "$expected_src_sha" ]; then
    c3_pass=true
    c3_msg="Original /home/guide.txt is intact."
  else
    c3_msg="Original /home/guide.txt was modified; leave input fixtures untouched."
  fi
fi
add_check "Original /home/guide.txt is preserved intact" "$c3_pass" 15 "$c3_msg"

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
