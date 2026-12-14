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

out="/home/decoded.txt"
expected_hash="36669c6be0cd6d366eb110b5ee8ff7b53d7c7a05c068633e8e2bfa728b636067"
expected_nonalpha="72379763dfd78871d884a85778c69a261434755d776c8e74e7a5c5def57437b2"
orig_hash="33865b720c72b81ebc6cd43e2977feefa7304a7f5b8aaf5d4165c5eb559dfa7d"

# Check 1 (15 pts): /home/decoded.txt exists and is non-empty
c1_pass=false
c1_msg="File /home/decoded.txt does not exist."
if [ -f "$out" ]; then
  if [ -s "$out" ]; then
    c1_pass=true
    c1_msg="/home/decoded.txt exists and is non-empty."
  else
    c1_msg="/home/decoded.txt exists but is empty."
  fi
fi
add_check "Output file /home/decoded.txt exists and is non-empty" "$c1_pass" 15 "$c1_msg"

# Check 2 (25 pts): Digits, spaces, punctuation, and line breaks preserved untouched
c2_pass=false
c2_msg="Cannot check non-letter preservation until /home/decoded.txt is non-empty."
if [ "$c1_pass" = "true" ]; then
  got_nonalpha=$(tr -d 'A-Za-z' < "$out" | sha256sum | awk '{print $1}')
  if [ "$got_nonalpha" = "$expected_nonalpha" ]; then
    c2_pass=true
    c2_msg="All digits, spaces, punctuation, and line breaks were preserved unchanged."
  else
    c2_msg="Digits, punctuation, or whitespace were altered (rotate only A-Z and a-z, never 0-9)."
  fi
fi
add_check "Digits, punctuation, and whitespace preserved unchanged" "$c2_pass" 25 "$c2_msg"

# Check 3 (45 pts): Both uppercase and lowercase letters decoded accurately
c3_pass=false
c3_msg="Cannot verify ROT13 decryption until /home/decoded.txt is non-empty."
if [ "$c1_pass" = "true" ]; then
  got_hash=$(hash_of "$out")
  if [ "$got_hash" = "$expected_hash" ]; then
    c3_pass=true
    c3_msg="All uppercase and lowercase letters in /home/decoded.txt match the exact decoded party invitation."
  elif grep -q 'SVANY HCQNGR' "$out" 2>/dev/null; then
    c3_msg="Uppercase letters are still encrypted (include both A-Z and a-z: tr 'A-Za-z' 'N-ZA-Mn-za-m')."
  elif [ "$got_hash" = "$orig_hash" ]; then
    c3_msg="/home/decoded.txt is still encrypted with ROT13."
  else
    c3_msg="/home/decoded.txt does not match the exact ROT13-decoded invitation."
  fi
fi
add_check "Uppercase and lowercase letters decoded accurately" "$c3_pass" 45 "$c3_msg"

# Check 4 (15 pts): Original /home/invitation.txt remains untouched
c4_pass=false
if [ -f /home/invitation.txt ] && [ "$(hash_of /home/invitation.txt)" = "$orig_hash" ]; then
  c4_pass=true
  c4_msg="Original /home/invitation.txt remains intact."
else
  c4_msg="Original /home/invitation.txt was removed or modified."
fi
add_check "Original /home/invitation.txt remains untouched" "$c4_pass" 15 "$c4_msg"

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
