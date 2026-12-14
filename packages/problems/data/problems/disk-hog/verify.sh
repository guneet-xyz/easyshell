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

out="/home/hog.txt"
expected_hog="dave"
expected_tree_hash="0900f6ac2dc8943b4bbd2b4f85f3353e1d393e9f24e56a4a2122bdf3eb1c8def"

# Check 1 (20 pts): /home/hog.txt exists and contains a single non-empty line
c1_pass=false
c1_msg="File /home/hog.txt does not exist."
raw_lines=""
if [ -f "$out" ]; then
  raw_lines=$(sed '/^[[:space:]]*$/d' "$out" 2>/dev/null || true)
  if [ -z "$raw_lines" ]; then
    c1_msg="/home/hog.txt exists but is empty."
  else
    line_count=$(printf '%s\n' "$raw_lines" | wc -l | tr -d ' ')
    if [ "$line_count" -eq 1 ]; then
      c1_pass=true
      c1_msg="/home/hog.txt exists and contains a single line."
    else
      c1_msg="/home/hog.txt contains ${line_count} lines; write only the single teammate name."
    fi
  fi
fi
add_check "Output file /home/hog.txt exists with one line" "$c1_pass" 20 "$c1_msg"

# Check 2 (55 pts): Identifies the exact disk hog (dave) as a bare folder name
c2_pass=false
c2_msg="Cannot verify teammate name until /home/hog.txt has one line."
if [ "$c1_pass" = "true" ]; then
  trimmed=$(printf '%s' "$raw_lines" | tr -d ' \t\r')
  if [ "$trimmed" = "$expected_hog" ]; then
    c2_pass=true
    c2_msg="Correctly identified the disk hog: dave (145,200 bytes across projects/ and hidden .npm/)."
  elif printf '%s' "$trimmed" | grep -q 'dave'; then
    c2_msg="Got '${trimmed}'; write only the bare folder name 'dave' (strip home-dirs/ and trailing / with basename)."
  elif [ "$trimmed" = "alice" ]; then
    c2_msg="Got 'alice'—alice has the single largest file (80 KB), but another teammate has a larger total once all nested and hidden folders (.npm/) are summed."
  elif [ "$trimmed" = "boss" ]; then
    c2_msg="Got 'boss'—boss uses the LEAST disk space! Check your sort direction (tail -n 1 with sort -n, or head -n 1 with sort -nr)."
  else
    c2_msg="Got '${trimmed}', which is not the teammate using the most total disk space."
  fi
fi
add_check "Correct disk hog name recorded in /home/hog.txt" "$c2_pass" 55 "$c2_msg"

# Check 3 (25 pts): /home/home-dirs/ remains completely untouched
c3_pass=false
if [ ! -d /home/home-dirs ]; then
  c3_msg="Directory /home/home-dirs is missing!"
else
  got_tree_hash=$(cd /home/home-dirs && find . -type f | sed 's|^\./||' | LC_ALL=C sort | while IFS= read -r f; do
    printf '%s|%s\n' "$f" "$(sha256sum "$f" | awk '{print $1}')"
  done | sha256sum | awk '{print $1}')
  if [ "$got_tree_hash" = "$expected_tree_hash" ]; then
    c3_pass=true
    c3_msg="All files under /home/home-dirs/ remain completely untouched."
  else
    c3_msg="Files inside /home/home-dirs/ were modified or removed."
  fi
fi
add_check "All files under /home/home-dirs/ remain untouched" "$c3_pass" 25 "$c3_msg"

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
