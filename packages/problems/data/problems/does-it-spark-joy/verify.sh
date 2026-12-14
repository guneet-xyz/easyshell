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

notes="/home/notes.md"
readme="/home/README.md"
expected_notes_sha="6acebfa9f08563d3bc7a750b4990b055005d55d1b46a9997e0836bc0e688cd9b"
expected_readme_sha="e0ead293975e73eedb34b651281d9cbf8721dd37e010cffa6682750860f14b04"

# Check 1 (20 pts): /home/notes.md has zero trailing spaces or tabs
c1_pass=false
c1_msg="File /home/notes.md does not exist."
if [ -f "$notes" ]; then
  if [ ! -s "$notes" ]; then
    c1_msg="/home/notes.md is empty (do not redirect a command reading notes.md directly into notes.md!)."
  elif grep -Eq '[[:blank:]]+$' "$notes"; then
    bad_ws=$(grep -Ec '[[:blank:]]+$' "$notes" || true)
    c1_msg="${bad_ws} line(s) in /home/notes.md still have trailing spaces or tabs."
  else
    c1_pass=true
    c1_msg="No trailing spaces or tabs remain on any line in /home/notes.md."
  fi
fi
add_check "No trailing spaces or tabs remain in /home/notes.md" "$c1_pass" 20 "$c1_msg"

# Check 2 (20 pts): No run of 2+ consecutive blank lines remains in /home/notes.md
c2_pass=false
c2_msg="Cannot check blank-line runs because /home/notes.md is missing or empty."
if [ -f "$notes" ] && [ -s "$notes" ]; then
  consec=$(awk '/^$/ { if (prev) { c++ }; prev = 1; next } { prev = 0 } END { print c + 0 }' "$notes")
  if [ "$consec" -eq 0 ]; then
    c2_pass=true
    c2_msg="No consecutive blank lines remain in /home/notes.md."
  else
    c2_msg="Found ${consec} extra consecutive blank line(s) in /home/notes.md (strip trailing whitespace FIRST, then collapse consecutive blank lines)."
  fi
fi
add_check "No consecutive blank lines remain in /home/notes.md" "$c2_pass" 20 "$c2_msg"

# Check 3 (35 pts): Exact tidied content matches (leading/internal whitespace and single edge blank lines preserved)
c3_pass=false
c3_msg="Cannot verify exact content because /home/notes.md is missing."
if [ -f "$notes" ]; then
  got_notes_sha=$(sha256sum "$notes" | awk '{print $1}')
  if [ "$got_notes_sha" = "$expected_notes_sha" ]; then
    c3_pass=true
    c3_msg="/home/notes.md matches the exact expected tidied content (leading/internal whitespace and single leading/trailing blank lines preserved)."
  else
    c3_msg="/home/notes.md does not match exact expected tidied output (preserve leading/internal spaces & tabs, and shrink leading/trailing blank runs to ONE blank line rather than deleting them)."
  fi
fi
add_check "/home/notes.md matches exact expected tidied content" "$c3_pass" 35 "$c3_msg"

# Check 4 (25 pts): Sibling /home/README.md intact and no extra/temp files left behind
c4_pass=false
readme_ok=false
if [ -f "$readme" ] && [ "$(sha256sum "$readme" | awk '{print $1}')" = "$expected_readme_sha" ]; then
  readme_ok=true
fi
extra_files=$(find /home -mindepth 1 -maxdepth 2 \
  ! -path '/home/notes.md' \
  ! -path '/home/README.md' \
  ! -path '/home/.ash_history' \
  ! -path '/home/.bash_history' \
  ! -path '/home/.sh_history' \
  ! -path '/home/.lesshst' \
  ! -path '/home/.viminfo' \
  2>/dev/null || true)
if [ "$readme_ok" = "true" ] && [ -z "$extra_files" ]; then
  c4_pass=true
  c4_msg="Sibling /home/README.md is intact and no extra temporary files exist in /home."
elif [ "$readme_ok" != "true" ]; then
  c4_msg="Sibling /home/README.md is missing or was modified; leave it untouched."
else
  extra_count=$(printf '%s\n' "$extra_files" | wc -l | tr -d ' ')
  c4_msg="Found ${extra_count} extra/temporary file(s) in /home—move or delete temporary files after replacing /home/notes.md."
fi
add_check "Sibling /home/README.md intact and no leftover temp files in /home" "$c4_pass" 25 "$c4_msg"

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
