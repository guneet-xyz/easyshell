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

out="/home/password.txt"
expected_pw="x=y+z==chirp"
orig_hash="4fe51005363e7c190b93e6c6e912a24fc539d1183874b6d5836991fa1ef6ab66"

# Check 1 (20 pts): /home/password.txt exists and contains a single non-empty line
c1_pass=false
c1_msg="File /home/password.txt does not exist."
raw_lines=""
if [ -f "$out" ]; then
  raw_lines=$(sed '/^[[:space:]]*$/d' "$out" 2>/dev/null || true)
  if [ -z "$raw_lines" ]; then
    c1_msg="/home/password.txt exists but is empty."
  else
    line_count=$(printf '%s\n' "$raw_lines" | wc -l | tr -d ' ')
    if [ "$line_count" -eq 1 ]; then
      c1_pass=true
      c1_msg="/home/password.txt exists and contains a single line."
    else
      c1_msg="/home/password.txt contains ${line_count} lines (anchor your search to ^PASSWORD= so decoys are excluded)."
    fi
  fi
fi
add_check "Output file /home/password.txt exists with one line" "$c1_pass" 20 "$c1_msg"

# Check 2 (60 pts): Exact admin password extracted (preserving embedded '=' characters)
c2_pass=false
c2_msg="Cannot verify password until /home/password.txt contains a single line."
if [ "$c1_pass" = "true" ]; then
  if [ "$raw_lines" = "$expected_pw" ]; then
    c2_pass=true
    c2_msg="Extracted the exact admin password from /home/app.bin."
  elif [ "$raw_lines" = "PASSWORD=${expected_pw}" ]; then
    c2_msg="/home/password.txt still includes the 'PASSWORD=' prefix; strip it with cut -d= -f2- or sed -n 's/^PASSWORD=//p'."
  elif [ "$raw_lines" = "x" ]; then
    c2_msg="Password was truncated at the second '='! Use cut -d= -f2- (with the trailing dash) or sed -n 's/^PASSWORD=//p'."
  elif [ "$raw_lines" = "melon123" ] || [ "$raw_lines" = "password1" ]; then
    c2_msg="Got a decoy password (${raw_lines}); anchor your pattern to ^PASSWORD= to ignore OLD_PASSWORD= and BACKUP_OLD_PASSWORD=."
  else
    c2_msg="Got '${raw_lines}', which does not match the exact string following ^PASSWORD= in /home/app.bin."
  fi
fi
add_check "Exact admin password saved to /home/password.txt" "$c2_pass" 60 "$c2_msg"

# Check 3 (20 pts): Original /home/app.bin remains untouched
c3_pass=false
if [ -f /home/app.bin ] && [ "$(hash_of /home/app.bin)" = "$orig_hash" ]; then
  c3_pass=true
  c3_msg="Original /home/app.bin remains intact."
else
  c3_msg="Original /home/app.bin was removed or modified."
fi
add_check "Original /home/app.bin remains untouched" "$c3_pass" 20 "$c3_msg"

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
