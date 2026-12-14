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

speech="/home/speech.txt"
seating="/home/seating-chart.txt"
expected_speech_sha="81b4666468ea89b0c353dd90441bd6fedf0ed1c96739f521432c194a48d4edbd"
expected_seating_sha="02dcfd7d52af9d941725ca94360b950c5d4bcd14ce144e5ea909be77491b1003"

# Check 1 (25 pts): /home/speech.txt exists and contains zero occurrences of "Kevin"
c1_pass=false
c1_msg="File /home/speech.txt does not exist."
if [ -f "$speech" ]; then
  if [ ! -s "$speech" ]; then
    c1_msg="/home/speech.txt is empty."
  elif grep -q 'Kevin' "$speech"; then
    rem=$(grep -o 'Kevin' "$speech" | wc -l | tr -d ' ')
    c1_msg="/home/speech.txt still contains ${rem} occurrence(s) of 'Kevin' (use the 'g' flag and avoid word boundaries so #TeamKevin, Kevinators, and KevinCon are redacted too)."
  else
    c1_pass=true
    c1_msg="No occurrences of 'Kevin' remain in /home/speech.txt."
  fi
fi
add_check "No 'Kevin' remains in /home/speech.txt" "$c1_pass" 25 "$c1_msg"

# Check 2 (45 pts): /home/speech.txt matches exact expected redacted text (SHA-256)
c2_pass=false
c2_msg="Cannot verify exact redacted speech because /home/speech.txt is missing."
if [ -f "$speech" ]; then
  got_speech_sha=$(sha256sum "$speech" | awk '{print $1}')
  if [ "$got_speech_sha" = "$expected_speech_sha" ]; then
    c2_pass=true
    c2_msg="/home/speech.txt matches the exact expected redacted speech (all 14 'Kevin' occurrences replaced with '[REDACTED]')."
  else
    c2_msg="/home/speech.txt does not match the exact expected redacted content (replace every 'Kevin' with '[REDACTED]' and leave everything else unchanged)."
  fi
fi
add_check "/home/speech.txt matches exact expected redacted content" "$c2_pass" 45 "$c2_msg"

# Check 3 (15 pts): Sibling /home/seating-chart.txt is preserved intact
c3_pass=false
c3_msg="Sibling file /home/seating-chart.txt is missing."
if [ -f "$seating" ]; then
  got_seating_sha=$(sha256sum "$seating" | awk '{print $1}')
  if [ "$got_seating_sha" = "$expected_seating_sha" ]; then
    c3_pass=true
    c3_msg="Sibling /home/seating-chart.txt is intact."
  else
    c3_msg="/home/seating-chart.txt was modified—only redact /home/speech.txt, not the seating chart!"
  fi
fi
add_check "Sibling /home/seating-chart.txt is preserved intact" "$c3_pass" 15 "$c3_msg"

# Check 4 (15 pts): No leftover temporary or extra files in /home
c4_pass=false
extra_files=$(find /home -mindepth 1 -maxdepth 2 \
  ! -path '/home/speech.txt' \
  ! -path '/home/seating-chart.txt' \
  ! -path '/home/.ash_history' \
  ! -path '/home/.bash_history' \
  ! -path '/home/.sh_history' \
  ! -path '/home/.lesshst' \
  ! -path '/home/.viminfo' \
  2>/dev/null || true)
if [ -z "$extra_files" ]; then
  c4_pass=true
  c4_msg="No extra or leftover temporary files exist in /home."
else
  extra_count=$(printf '%s\n' "$extra_files" | wc -l | tr -d ' ')
  c4_msg="Found ${extra_count} extra file(s) in /home—edit /home/speech.txt in place and remove any temporary files."
fi
add_check "No extra or leftover temporary files in /home" "$c4_pass" 15 "$c4_msg"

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
