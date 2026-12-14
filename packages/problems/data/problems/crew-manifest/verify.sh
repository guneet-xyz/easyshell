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

out="/home/crew-names.txt"
src="/home/manifest.txt"
expected_src_sha="116688510bb81e85839a1d82a73818f39980091749c0c76c1cff30a890363d95"
expected_out_sha="edb2bff26a7b62a32f9a3136ca294e943b3e7e4b5bd7110b828fb444f63d51b4"

# Check 1 (15 pts): Output file exists and is non-empty
c1_pass=false
c1_msg="File /home/crew-names.txt does not exist."
if [ -f "$out" ]; then
  if [ -s "$out" ]; then
    c1_pass=true
    c1_msg="/home/crew-names.txt exists and is non-empty."
  else
    c1_msg="/home/crew-names.txt exists but is empty."
  fi
fi
add_check "Output file /home/crew-names.txt exists and is non-empty" "$c1_pass" 15 "$c1_msg"

# Check 2 (25 pts): Comment lines excluded and colon-separated extra fields stripped
c2_pass=false
c2_msg="Cannot check formatting until /home/crew-names.txt is non-empty."
if [ "$c1_pass" = "true" ]; then
  if grep -q '^#' "$out"; then
    c2_msg="/home/crew-names.txt still contains comment lines starting with '#' (use grep -v '^#')."
  elif grep -q ':' "$out"; then
    c2_msg="/home/crew-names.txt still contains ':' characters—extract only the first colon-separated field."
  else
    c2_pass=true
    c2_msg="Comment lines are excluded and only the first field is present on each line."
  fi
fi
add_check "Comments excluded and extra colon fields stripped" "$c2_pass" 25 "$c2_msg"

# Check 3 (45 pts): Exact 16 crew names in original order (preserving spaces and # in names)
c3_pass=false
c3_msg="Cannot verify crew list until /home/crew-names.txt is non-empty."
if [ "$c1_pass" = "true" ]; then
  got_out_sha=$(sha256sum "$out" | awk '{print $1}')
  if [ "$got_out_sha" = "$expected_out_sha" ]; then
    c3_pass=true
    c3_msg="All 16 crew names match in exact order (including spaced names and '#' inside names like Unit #7)."
  else
    got_lines=$(wc -l < "$out" | tr -d ' ')
    if [ "$got_lines" -ne 16 ]; then
      c3_msg="Expected 16 crew names, found ${got_lines} lines (make sure you didn't drop Unit #7 or Clone #42 with an unanchored grep -v '#')."
    else
      c3_msg="Crew names do not match expected output (check that names with spaces like 'Anne Bonny' and 'Sir Reginald Wobblesworth III' are not truncated)."
    fi
  fi
fi
add_check "All 16 crew names match exact expected list and order" "$c3_pass" 45 "$c3_msg"

# Check 4 (15 pts): Original /home/manifest.txt is intact
c4_pass=false
c4_msg="Original /home/manifest.txt is missing."
if [ -f "$src" ]; then
  got_sha=$(sha256sum "$src" | awk '{print $1}')
  if [ "$got_sha" = "$expected_src_sha" ]; then
    c4_pass=true
    c4_msg="Original /home/manifest.txt is intact."
  else
    c4_msg="Original /home/manifest.txt was modified; leave input fixtures untouched."
  fi
fi
add_check "Original /home/manifest.txt is preserved intact" "$c4_pass" 15 "$c4_msg"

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
