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

out="/home/secret.txt"
expected_hash="56964df855bef5d59e7f01d1805298afb0fa504b5a01670571afbe1f4679fc26"

# Check 1 (25 pts): /home/secret.txt exists and is a non-empty regular file
c1_pass=false
c1_msg="File /home/secret.txt does not exist (keep peeling layers from doll.tar.gz!)."
if [ -f "$out" ]; then
  if [ -s "$out" ]; then
    c1_pass=true
    c1_msg="/home/secret.txt exists and is non-empty."
  else
    c1_msg="/home/secret.txt exists but is empty."
  fi
fi
add_check "File /home/secret.txt exists and is non-empty" "$c1_pass" 25 "$c1_msg"

# Check 2 (50 pts): /home/secret.txt contains the exact unpacked secret message
c2_pass=false
c2_msg="Cannot verify secret content until /home/secret.txt exists."
if [ "$c1_pass" = "true" ]; then
  got_hash=$(hash_of "$out")
  if [ "$got_hash" = "$expected_hash" ]; then
    c2_pass=true
    c2_msg="/home/secret.txt matches the exact secret intel from the innermost layer."
  elif grep -q 'Archive:\|inflating:' "$out" 2>/dev/null; then
    c2_msg="/home/secret.txt contains unzip progress messages (use unzip -q and avoid redirecting command output into secret.txt)."
  else
    c2_msg="/home/secret.txt content does not match the unpacked secret from doll.tar.gz."
  fi
fi
add_check "File /home/secret.txt matches the exact unpacked secret" "$c2_pass" 50 "$c2_msg"

# Check 3 (25 pts): No leftover intermediate archive layers cluttering /home
c3_pass=false
leftovers=$(find /home -maxdepth 1 -type f \( -name '*.tar' -o -name '*.tar.gz' -o -name '*.tar.bz2' -o -name '*.tar.xz' -o -name '*.zip' -o -name '*.gz' -o -name '*.bz2' -o -name '*.xz' \) ! -name 'doll.tar.gz' 2>/dev/null || true)
if [ -z "$leftovers" ]; then
  c3_pass=true
  c3_msg="No intermediate archive layers remain in /home."
else
  rem_count=$(printf '%s\n' "$leftovers" | wc -l | tr -d ' ')
  c3_msg="${rem_count} intermediate archive layer(s) still remain in /home (delete each layer as you unpack, or unpack in /tmp)."
fi
add_check "No intermediate archive layers remain in /home" "$c3_pass" 25 "$c3_msg"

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
