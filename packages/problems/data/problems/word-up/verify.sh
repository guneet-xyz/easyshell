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

out="/home/top-words.txt"
src="/home/shakespeare.txt"
expected_src_sha="64ddbe2329785a65fb27ccc5ed61f73500b52317d6a9d034887a5e4aed9a249b"
expected_out=$(cat <<'EOF'
i 81
and 64
to 59
the 56
romeo 40
EOF
)

# Check 1 (15 pts): Output file exists and contains exactly 5 lines
c1_pass=false
c1_msg="File /home/top-words.txt does not exist."
if [ -f "$out" ]; then
  if [ ! -s "$out" ]; then
    c1_msg="/home/top-words.txt exists but is empty."
  else
    got_lines=$(wc -l < "$out" | tr -d ' ')
    if [ "$got_lines" -eq 5 ]; then
      c1_pass=true
      c1_msg="/home/top-words.txt exists and contains exactly 5 lines."
    else
      c1_msg="/home/top-words.txt must contain exactly 5 lines (found ${got_lines})."
    fi
  fi
fi
add_check "Output file /home/top-words.txt exists and contains 5 lines" "$c1_pass" 15 "$c1_msg"

# Check 2 (20 pts): Every line formatted as lowercase "<word> <count>"
c2_pass=false
c2_msg="Cannot check line format until /home/top-words.txt has 5 lines."
if [ "$c1_pass" = "true" ]; then
  bad_fmt=$(grep -Evc '^[a-z]+ [0-9]+$' "$out" || true)
  if [ "$bad_fmt" -eq 0 ]; then
    c2_pass=true
    c2_msg="All 5 lines match lowercase '<word> <count>' format."
  else
    c2_msg="Every line must be lowercase '<word> <count>' with no leading spaces (remember to lowercase and swap uniq -c's '<count> <word>' columns)."
  fi
fi
add_check "Lines formatted as lowercase '<word> <count>'" "$c2_pass" 20 "$c2_msg"

# Check 3 (50 pts): Exact top 5 words, counts, and alphabetical tie-break
c3_pass=false
c3_msg="Cannot verify top 5 words until /home/top-words.txt has 5 lines."
if [ "$c1_pass" = "true" ]; then
  got_content=$(cat "$out")
  if [ "$got_content" = "$expected_out" ]; then
    c3_pass=true
    c3_msg="Top 5 words, frequencies, and alphabetical tie-break ('romeo 40' ahead of 'thou 40') match exactly."
  else
    c3_msg="Top 5 words do not match expected output (split on non-letters [A-Za-z]+, lowercase all words, sort counts descending with ascending alphabetical tie-break)."
  fi
fi
add_check "Top 5 words, counts, and tie-break match exactly" "$c3_pass" 50 "$c3_msg"

# Check 4 (15 pts): Original /home/shakespeare.txt is intact
c4_pass=false
c4_msg="Original /home/shakespeare.txt is missing."
if [ -f "$src" ]; then
  got_sha=$(sha256sum "$src" | awk '{print $1}')
  if [ "$got_sha" = "$expected_src_sha" ]; then
    c4_pass=true
    c4_msg="Original /home/shakespeare.txt is intact."
  else
    c4_msg="Original /home/shakespeare.txt was modified; leave input fixtures untouched."
  fi
fi
add_check "Original /home/shakespeare.txt is preserved intact" "$c4_pass" 15 "$c4_msg"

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
