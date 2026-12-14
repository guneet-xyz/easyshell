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

out="/home/guest-list.txt"
src="/home/rsvps.txt"
expected_src_sha="6ba5f8dad65cf8871f795f98dd5d2c389bd9a17fd7de90ee47a0c9b54ba98a12"
expected_out_sha="ec056555a80fb7fe458ea48c8e3ff096153c9e916f43dd1d939e5c492296d3d8"

# Check 1 (15 pts): Output file exists and is non-empty
c1_pass=false
c1_msg="File /home/guest-list.txt does not exist."
if [ -f "$out" ]; then
  if [ -s "$out" ]; then
    c1_pass=true
    c1_msg="/home/guest-list.txt exists and is non-empty."
  else
    c1_msg="/home/guest-list.txt exists but is empty."
  fi
fi
add_check "Output file /home/guest-list.txt exists and is non-empty" "$c1_pass" 15 "$c1_msg"

# Check 2 (25 pts): No duplicate guest names remain
c2_pass=false
c2_msg="Cannot check duplicates until /home/guest-list.txt is non-empty."
if [ "$c1_pass" = "true" ]; then
  total_lines=$(wc -l < "$out" | tr -d ' ')
  uniq_lines=$(sort -u "$out" | wc -l | tr -d ' ')
  if [ "$total_lines" -eq "$uniq_lines" ]; then
    c2_pass=true
    c2_msg="No duplicate guest names remain (${total_lines} unique lines)."
  else
    dup_count=$((total_lines - uniq_lines))
    c2_msg="/home/guest-list.txt still contains ${dup_count} duplicate line(s)—sort BEFORE running uniq (or use sort -u)."
  fi
fi
add_check "No duplicate guest names remain in /home/guest-list.txt" "$c2_pass" 25 "$c2_msg"

# Check 3 (45 pts): Exact byte-sorted, case-sensitive deduplicated list of 41 guests
c3_pass=false
c3_msg="Cannot verify guest list until /home/guest-list.txt is non-empty."
if [ "$c1_pass" = "true" ]; then
  got_out_sha=$(sha256sum "$out" | awk '{print $1}')
  if [ "$got_out_sha" = "$expected_out_sha" ]; then
    c3_pass=true
    c3_msg="All 41 unique guests match exact byte-order, case-sensitive sorting."
  else
    got_lines=$(wc -l < "$out" | tr -d ' ')
    if [ "$got_lines" -lt 41 ]; then
      c3_msg="Expected 41 unique case-sensitive guests, found ${got_lines} (do not use case-folding -f; 'Alice' and 'alice' are separate guests)."
    else
      c3_msg="/home/guest-list.txt does not match the exact byte-sorted, deduplicated guest list."
    fi
  fi
fi
add_check "Guest list matches exact byte-sorted, case-sensitive unique names" "$c3_pass" 45 "$c3_msg"

# Check 4 (15 pts): Original /home/rsvps.txt is intact
c4_pass=false
c4_msg="Original /home/rsvps.txt is missing."
if [ -f "$src" ]; then
  got_sha=$(sha256sum "$src" | awk '{print $1}')
  if [ "$got_sha" = "$expected_src_sha" ]; then
    c4_pass=true
    c4_msg="Original /home/rsvps.txt is intact."
  else
    c4_msg="Original /home/rsvps.txt was modified; leave input fixtures untouched."
  fi
fi
add_check "Original /home/rsvps.txt is preserved intact" "$c4_pass" 15 "$c4_msg"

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
