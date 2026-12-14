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

out="/home/emails.txt"
src="/home/email.txt"
expected_src_sha="ce5c29ce4f572b575b67ce644d0a0040ef5b4469c72b0413baf2cd1d763daee5"
expected_sorted_sha="ee60d2879c35e58041107a21527c2d27b2f0c4c4f289f617be6bcff20ec28e6e"
expected_count=20

# Check 1 (20 pts): /home/emails.txt exists and has one clean email address per line
c1_pass=false
c1_msg="File /home/emails.txt does not exist."
line_count=0
if [ -f "$out" ]; then
  if [ ! -s "$out" ]; then
    c1_msg="/home/emails.txt exists but is empty."
  else
    bad_lines=0
    while IFS= read -r line || [ -n "$line" ]; do
      line_count=$((line_count + 1))
      if ! printf '%s\n' "$line" | grep -Eq '^[^@[:space:]]+@[^@[:space:]]+$'; then
        bad_lines=$((bad_lines + 1))
      fi
    done < "$out"
    if [ "$bad_lines" -gt 0 ]; then
      c1_msg="/home/emails.txt contains ${bad_lines} line(s) that are not a standalone email address (did you forget grep -o?)."
    else
      c1_pass=true
      c1_msg="/home/emails.txt exists with ${line_count} standalone email address line(s)."
    fi
  fi
fi
add_check "Output /home/emails.txt contains one email address per line" "$c1_pass" 20 "$c1_msg"

# Check 2 (30 pts): All 20 unique emails are present with zero duplicates
c2_pass=false
c2_msg="Cannot verify email set until /home/emails.txt contains valid email lines."
if [ "$c1_pass" = "true" ]; then
  uniq_count=$(LC_ALL=C sort -u "$out" | wc -l | tr -d ' ')
  uniq_sha=$(LC_ALL=C sort -u "$out" | sha256sum | awk '{print $1}')
  if [ "$line_count" -ne "$uniq_count" ]; then
    c2_msg="Found duplicate email addresses (${line_count} lines, ${uniq_count} unique); deduplicate with sort -u."
  elif [ "$uniq_sha" = "$expected_sorted_sha" ]; then
    c2_pass=true
    c2_msg="All ${expected_count} unique email addresses are present with no duplicates."
  else
    c2_msg="Expected ${expected_count} unique emails matching /home/email.txt, got ${uniq_count}."
  fi
fi
add_check "All 20 unique emails extracted without duplicates" "$c2_pass" 30 "$c2_msg"

# Check 3 (35 pts): Lines are sorted alphabetically
c3_pass=false
c3_msg="Cannot verify sort order until all 20 unique emails are present."
if [ "$c2_pass" = "true" ]; then
  got_sha=$(sed '/^$/d' "$out" | sha256sum | awk '{print $1}')
  if [ "$got_sha" = "$expected_sorted_sha" ]; then
    c3_pass=true
    c3_msg="Email addresses in /home/emails.txt are sorted alphabetically."
  else
    c3_msg="Email addresses in /home/emails.txt are not sorted alphabetically (use sort -u)."
  fi
fi
add_check "Email addresses in /home/emails.txt are sorted alphabetically" "$c3_pass" 35 "$c3_msg"

# Check 4 (15 pts): Original /home/email.txt is preserved intact
c4_pass=false
c4_msg="Original /home/email.txt is missing."
if [ -f "$src" ]; then
  got_src_sha=$(sha256sum "$src" | awk '{print $1}')
  if [ "$got_src_sha" = "$expected_src_sha" ]; then
    c4_pass=true
    c4_msg="Original /home/email.txt is intact."
  else
    c4_msg="Original /home/email.txt was modified; leave input fixtures untouched."
  fi
fi
add_check "Original /home/email.txt is preserved intact" "$c4_pass" 15 "$c4_msg"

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
