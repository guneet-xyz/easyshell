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

out="/home/pay-day.sh"
expected_hash="94ab21f74fd864b757603b7e39b4b4d3d27d04ab7408a91f10b31b9a0366c014"
old_hash="f6341e85509c853b978ae6c0f69e9bae8d271abf333b5c7b1869fc8f52bb028c"
notes_hash="0dbe98905e9fa16dc5121459c2802c27755e27e981172c7e0504a1b4144ca363"
csv_hash="b06152b2382e069b80972fccba0f12c2f13577212e683619ff2766cf3cbafb21"

# Check 1 (20 pts): /home/pay-day.sh exists, was overwritten, and has exactly 6 lines
c1_pass=false
if [ ! -f "$out" ]; then
  c1_msg="File /home/pay-day.sh does not exist."
elif [ "$(hash_of "$out")" = "$old_hash" ]; then
  c1_msg="/home/pay-day.sh still contains the old expanded script."
else
  lines=$(wc -l < "$out" | tr -d ' ')
  if [ "$lines" -eq 6 ]; then
    c1_pass=true
    c1_msg="/home/pay-day.sh exists and has exactly 6 lines."
  else
    c1_msg="/home/pay-day.sh has ${lines} line(s); expected 6 (use > instead of >> to replace the old script)."
  fi
fi
add_check "/home/pay-day.sh exists with exactly 6 lines" "$c1_pass" 20 "$c1_msg"

# Check 2 (30 pts): All literal $, command substitutions, backticks, and \$5 survived unexpanded
c2_pass=false
c2_msg="Create /home/pay-day.sh first."
if [ -f "$out" ]; then
  if grep -Fq '$USER' "$out" && \
     grep -Fq '$(date +%A)' "$out" && \
     grep -Fq '`whoami`' "$out" && \
     grep -Fq '$1,000,000' "$out" && \
     grep -Fq '\$5' "$out"; then
    c2_pass=true
    c2_msg="All literal \$ variables, command substitutions, backticks, and backslashes were preserved."
  else
    c2_msg="One or more \$, \$(...), backticks, or \\\$5 were expanded by the shell! Quote the heredoc delimiter: <<'EOF'."
  fi
fi
add_check "Variables, backticks, and backslashes remained literal" "$c2_pass" 30 "$c2_msg"

# Check 3 (35 pts): Exact byte-for-byte match
c3_pass=false
c3_msg="File /home/pay-day.sh does not exist."
if [ -f "$out" ]; then
  if [ "$(hash_of "$out")" = "$expected_hash" ]; then
    c3_pass=true
    c3_msg="/home/pay-day.sh matches the required 6-line script byte-for-byte."
  else
    c3_msg="/home/pay-day.sh differs from the required script (verify exact quotes, spacing, and trailing newline)."
  fi
fi
add_check "/home/pay-day.sh matches required script byte-for-byte" "$c3_pass" 35 "$c3_msg"

# Check 4 (15 pts): Sibling files /home/notes.txt and /home/timesheet.csv remain untouched
c4_pass=false
c4_msg="Sibling file /home/notes.txt or /home/timesheet.csv was modified or removed."
if [ -f /home/notes.txt ] && [ "$(hash_of /home/notes.txt)" = "$notes_hash" ] && \
   [ -f /home/timesheet.csv ] && [ "$(hash_of /home/timesheet.csv)" = "$csv_hash" ]; then
  c4_pass=true
  c4_msg="Sibling files /home/notes.txt and /home/timesheet.csv remain completely intact."
fi
add_check "Sibling files remain untouched" "$c4_pass" 15 "$c4_msg"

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
