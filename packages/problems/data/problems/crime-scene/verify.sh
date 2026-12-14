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

out="/home/fatal-context.txt"
src="/home/app.log"
expected_src_sha="6ffc4ffe2d354a2c17b0f80958650e4a102e6949884a894c034e63d348428f48"
expected_out_sha="4b358989ec5502870877d48976a4c41091f6ab9cf67c0bf4c758d2287b0b29a5"
expected_fatal_count=10
expected_total_lines=29

# Check 1 (20 pts): /home/fatal-context.txt exists and includes all 10 uppercase FATAL lines (no lowercase-only matches)
c1_pass=false
c1_msg="File /home/fatal-context.txt does not exist."
if [ -f "$out" ]; then
  if [ ! -s "$out" ]; then
    c1_msg="/home/fatal-context.txt exists but is empty."
  else
    upper_count=$(grep -c 'FATAL' "$out" || true)
    lower_count=$(grep -i 'fatal' "$out" | grep -cv 'FATAL' || true)
    if [ "$lower_count" -gt 0 ]; then
      c1_msg="/home/fatal-context.txt includes ${lower_count} lowercase 'fatal' decoy line(s); match uppercase FATAL case-sensitively (no -i)."
    elif [ "$upper_count" -lt "$expected_fatal_count" ]; then
      c1_msg="Found ${upper_count} uppercase FATAL line(s), expected ${expected_fatal_count} (remember FATAL inside another word like FATALITY counts too)."
    elif [ "$upper_count" -gt "$expected_fatal_count" ]; then
      c1_msg="Found ${upper_count} uppercase FATAL line(s), expected ${expected_fatal_count} (avoid duplicating lines when groups overlap)."
    else
      c1_pass=true
      c1_msg="All ${expected_fatal_count} uppercase FATAL lines are present with zero lowercase decoys."
    fi
  fi
fi
add_check "All uppercase FATAL matches present without lowercase decoys" "$c1_pass" 20 "$c1_msg"

# Check 2 (30 pts): Before-context lines (not after-context) are included
c2_pass=false
c2_msg="Cannot verify before-context lines until all uppercase FATAL matches are present."
if [ "$c1_pass" = "true" ]; then
  got_lines=$(wc -l < "$out" | tr -d ' ')
  has_after_clue=$(grep -c 'INFO \[supervisor\] restarting the app' "$out" || true)
  has_before_clue=$(grep -c 'WARN \[feed\] heap at 61/64 MiB' "$out" || true)
  if [ "$got_lines" -eq "$expected_fatal_count" ]; then
    c2_msg="/home/fatal-context.txt contains only the FATAL lines; include the 2 lines before each match with grep -B 2."
  elif [ "$has_after_clue" -gt 1 ] && [ "$has_before_clue" -eq 0 ]; then
    c2_msg="/home/fatal-context.txt appears to include lines AFTER each FATAL match (-A 2) instead of BEFORE (-B 2)."
  elif [ "$has_before_clue" -ge 1 ]; then
    c2_pass=true
    c2_msg="Preceding context lines before FATAL crashes are included."
  else
    c2_msg="Expected 2 lines of before-context for each FATAL match (use grep -B 2 FATAL /home/app.log)."
  fi
fi
add_check "Two lines of before-context included for each FATAL match" "$c2_pass" 30 "$c2_msg"

# Check 3 (35 pts): Exact output match (merged overlaps, top-of-file boundary, and '--' separators)
c3_pass=false
c3_msg="Cannot verify exact merged groups and '--' separators until before-context is included."
if [ "$c2_pass" = "true" ]; then
  got_sha=$(awk '{sub(/\r$/, ""); print}' "$out" | sha256sum | awk '{print $1}')
  if [ "$got_sha" = "$expected_out_sha" ]; then
    c3_pass=true
    c3_msg="/home/fatal-context.txt matches the exact merged groups and '--' separators (${expected_total_lines} lines)."
  else
    c3_msg="/home/fatal-context.txt does not match exact grep -B 2 FATAL output (check merged overlaps, touching groups, and '--' separators)."
  fi
fi
add_check "Exact merged context groups and '--' separators match" "$c3_pass" 35 "$c3_msg"

# Check 4 (15 pts): Original /home/app.log is preserved intact
c4_pass=false
c4_msg="Original /home/app.log is missing."
if [ -f "$src" ]; then
  got_src_sha=$(sha256sum "$src" | awk '{print $1}')
  if [ "$got_src_sha" = "$expected_src_sha" ]; then
    c4_pass=true
    c4_msg="Original /home/app.log is intact."
  else
    c4_msg="Original /home/app.log was modified; leave input fixtures untouched."
  fi
fi
add_check "Original /home/app.log is preserved intact" "$c4_pass" 15 "$c4_msg"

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
