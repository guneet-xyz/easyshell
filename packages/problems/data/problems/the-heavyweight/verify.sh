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

out="/home/heaviest.txt"
expected_path="storage/.cache/old backups/final final (2).iso"
expected_tree_hash="a3a9deb6108e5103d76a6426c4310a424e3331bbc1df7dda3bbddeba25b3b47b"

# Check 1 (20 pts): /home/heaviest.txt exists and contains a single non-empty line
c1_pass=false
c1_msg="File /home/heaviest.txt does not exist."
raw_lines=""
if [ -f "$out" ]; then
  raw_lines=$(sed '/^[[:space:]]*$/d' "$out" 2>/dev/null || true)
  if [ -z "$raw_lines" ]; then
    c1_msg="/home/heaviest.txt exists but is empty."
  else
    line_count=$(printf '%s\n' "$raw_lines" | wc -l | tr -d ' ')
    if [ "$line_count" -eq 1 ]; then
      c1_pass=true
      c1_msg="/home/heaviest.txt exists and contains a single path line."
    else
      c1_msg="/home/heaviest.txt contains ${line_count} lines; write only the single largest file path."
    fi
  fi
fi
add_check "Output file /home/heaviest.txt exists with one path" "$c1_pass" 20 "$c1_msg"

# Check 2 (55 pts): Identifies the exact largest regular file under /home/storage
c2_pass=false
c2_msg="Cannot verify file path until /home/heaviest.txt contains one line."
if [ "$c1_pass" = "true" ]; then
  normalized=$(printf '%s\n' "$raw_lines" | sed -e 's|^/home/||' -e 's|^\./||')
  if [ "$normalized" = "$expected_path" ]; then
    c2_pass=true
    c2_msg="Correctly identified the largest file: ${expected_path} (52,000 bytes)."
  elif [ "$normalized" = "storage" ] || [ -d "/home/$normalized" ]; then
    c2_msg="/home/heaviest.txt points to a directory (${normalized}), not a regular file (avoid du -a which ranks directory totals)."
  elif printf '%s\n' "$normalized" | grep -qE '^[0-9]+[[:space:]]'; then
    c2_msg="/home/heaviest.txt still includes the byte size prefix; strip it with cut -d ' ' -f 2-."
  elif [ "$normalized" = "storage/.cache/old" ]; then
    c2_msg="Path was truncated at the first space; use cut -d ' ' -f 2- (with the trailing dash) to keep the full path."
  else
    c2_msg="Got '${normalized}', which is not the largest regular file under /home/storage (check hidden directories and paths with spaces)."
  fi
fi
add_check "Exact largest regular file path recorded in /home/heaviest.txt" "$c2_pass" 55 "$c2_msg"

# Check 3 (25 pts): /home/storage remains completely untouched
c3_pass=false
if [ ! -d /home/storage ]; then
  c3_msg="Directory /home/storage is missing!"
else
  got_tree_hash=$(cd /home/storage && find . -type f | sed 's|^\./||' | LC_ALL=C sort | while IFS= read -r f; do
    printf '%s|%s\n' "$f" "$(sha256sum "$f" | awk '{print $1}')"
  done | sha256sum | awk '{print $1}')
  if [ "$got_tree_hash" = "$expected_tree_hash" ]; then
    c3_pass=true
    c3_msg="All 23 files under /home/storage remain completely untouched."
  else
    c3_msg="Files inside /home/storage were modified or removed (find the culprit first without deleting anything!)."
  fi
fi
add_check "All files under /home/storage remain untouched" "$c3_pass" 25 "$c3_msg"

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
