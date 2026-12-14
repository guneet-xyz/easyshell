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

out="/home/file-count.txt"
expected_files=37
visible_only=29
total_with_dirs=52

# Check 1 (25 pts): Output file exists and contains a single integer
c1_pass=false
c1_msg="File /home/file-count.txt does not exist."
recorded=""
if [ -f "$out" ]; then
  non_empty=$(sed '/^[[:space:]]*$/d' "$out" 2>/dev/null || true)
  line_count=0
  if [ -n "$non_empty" ]; then
    line_count=$(printf '%s\n' "$non_empty" | wc -l | tr -d ' ')
  fi
  trimmed=$(printf '%s' "$non_empty" | tr -d '[:space:]')
  if [ "$line_count" -eq 1 ] && printf '%s\n' "$trimmed" | grep -Eq '^[0-9]+$'; then
    recorded="$trimmed"
    c1_pass=true
    c1_msg="/home/file-count.txt exists and contains a valid integer (${recorded})."
  elif [ -z "$non_empty" ]; then
    c1_msg="/home/file-count.txt exists but is empty."
  else
    c1_msg="/home/file-count.txt must contain only a single integer (no filenames or extra lines)."
  fi
fi
add_check "Output file /home/file-count.txt contains a single integer" "$c1_pass" 25 "$c1_msg"

# Check 2 (50 pts): Recorded count matches all 37 regular files (including hidden files)
c2_pass=false
c2_msg="Cannot verify file count until /home/file-count.txt contains a single integer."
if [ "$c1_pass" = "true" ]; then
  if [ "$recorded" -eq "$expected_files" ]; then
    c2_pass=true
    c2_msg="Recorded count (${recorded}) accurately matches all regular files under /home/workspace."
  elif [ "$recorded" -eq "$visible_only" ]; then
    c2_msg="Recorded count (${recorded}) only counts visible files; hidden files and files inside hidden directories must be counted too."
  elif [ "$recorded" -eq "$total_with_dirs" ]; then
    c2_msg="Recorded count (${recorded}) includes directories; count regular files only (use -type f)."
  else
    c2_msg="Recorded count (${recorded}) does not match the number of regular files under /home/workspace."
  fi
fi
add_check "Recorded count matches all regular files under /home/workspace" "$c2_pass" 50 "$c2_msg"

# Check 3 (25 pts): Workspace directory remains intact
c3_pass=false
c3_msg="Directory /home/workspace is missing or was modified."
if [ -d /home/workspace ]; then
  ws_count=$(find /home/workspace -type f 2>/dev/null | wc -l | tr -d ' ')
  if [ "$ws_count" -eq "$expected_files" ]; then
    c3_pass=true
    c3_msg="All files under /home/workspace remain intact."
  else
    c3_msg="/home/workspace was modified (expected ${expected_files} files on disk, found ${ws_count})."
  fi
fi
add_check "Files under /home/workspace remain intact" "$c3_pass" 25 "$c3_msg"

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
