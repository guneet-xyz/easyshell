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

out="/home/found.txt"
expected=$(cat <<'EOF'
workspace/backups/old/target.txt
workspace/configs/target.txt
workspace/docs/project/target.txt
workspace/logs/old_logs/target.txt
workspace/media/target.txt
workspace/research/old drafts/target.txt
workspace/target.txt
EOF
)

# Check 1 (20 pts): Output file exists and is non-empty
c1_pass=false
c1_msg="File /home/found.txt does not exist."
raw_lines=""
if [ -f "$out" ]; then
  raw_lines=$(sed '/^[[:space:]]*$/d' "$out" 2>/dev/null || true)
  if [ -n "$raw_lines" ]; then
    c1_pass=true
    c1_msg="/home/found.txt exists and is non-empty."
  else
    c1_msg="/home/found.txt exists but is empty."
  fi
fi
add_check "Output file /home/found.txt exists and is non-empty" "$c1_pass" 20 "$c1_msg"

normalized=""
if [ "$c1_pass" = "true" ]; then
  normalized=$(printf '%s\n' "$raw_lines" | sed -e 's|^/home/||' -e 's|^\./||')
fi

# Check 2 (35 pts): All 7 target.txt files are listed
c2_pass=false
c2_msg="Missing one or more target.txt paths in /home/found.txt."
if [ "$c1_pass" = "true" ]; then
  missing=0
  while IFS= read -r exp_path; do
    if ! printf '%s\n' "$normalized" | grep -Fxq -- "$exp_path"; then
      missing=$((missing + 1))
    fi
  done <<EOF
$expected
EOF
  if [ "$missing" -eq 0 ]; then
    c2_pass=true
    c2_msg="All 7 target.txt files under /home/workspace are listed."
  else
    c2_msg="Missing ${missing} of 7 expected target.txt paths (use paths under workspace/ or /home/workspace/)."
  fi
fi
add_check "All 7 target.txt files under /home/workspace are listed" "$c2_pass" 35 "$c2_msg"

# Check 3 (25 pts): No non-target files or duplicates included
c3_pass=false
c3_msg="Cannot validate entries until /home/found.txt is non-empty."
if [ "$c1_pass" = "true" ]; then
  line_count=$(printf '%s\n' "$normalized" | wc -l | tr -d ' ')
  sorted_unique=$(printf '%s\n' "$normalized" | LC_ALL=C sort -u)
  unique_count=$(printf '%s\n' "$sorted_unique" | wc -l | tr -d ' ')
  extras=0
  while IFS= read -r got_path; do
    if ! printf '%s\n' "$expected" | grep -Fxq -- "$got_path"; then
      extras=$((extras + 1))
    fi
  done <<EOF
$sorted_unique
EOF
  if [ "$extras" -gt 0 ]; then
    c3_msg="/home/found.txt includes ${extras} unexpected or non-target path(s)."
  elif [ "$line_count" -ne "$unique_count" ]; then
    c3_msg="/home/found.txt contains duplicate path entries."
  else
    c3_pass=true
    c3_msg="Only exact target.txt matches are listed with no duplicates."
  fi
fi
add_check "No non-target files or duplicate paths included" "$c3_pass" 25 "$c3_msg"

# Check 4 (20 pts): Paths are sorted alphabetically
c4_pass=false
c4_msg="Cannot check sort order until /home/found.txt is non-empty."
if [ "$c1_pass" = "true" ]; then
  sorted_raw=$(printf '%s\n' "$raw_lines" | LC_ALL=C sort)
  if [ "$raw_lines" = "$sorted_raw" ] && [ "$c2_pass" = "true" ] && [ "$c3_pass" = "true" ]; then
    c4_pass=true
    c4_msg="Paths in /home/found.txt are sorted in alphabetical order."
  elif [ "$raw_lines" != "$sorted_raw" ]; then
    c4_msg="Paths in /home/found.txt are not sorted alphabetically (pipe through sort)."
  else
    c4_msg="Sort order check requires the exact set of 7 target.txt paths."
  fi
fi
add_check "Paths in /home/found.txt are sorted alphabetically" "$c4_pass" 20 "$c4_msg"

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
