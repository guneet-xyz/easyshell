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

payload_hash="54177f443f93d0ec2fa7fc2a15948578ed301bfb3a95ffc21527bf4682e312c7"
notes_hash="19166636ff741415571717bce8c26386461dd525affa301d5b8a0a61c45533a9"
other_hash="1d68d8f7359d5510a6b636e8dfc5bbe100b6271a6be550d30c7f1025a7535079"

# Check 1 (25 pts): /home/datadir exists as a directory
c1_pass=false
c1_msg="Directory /home/datadir does not exist."
if [ -d /home/datadir ]; then
  c1_pass=true
  c1_msg="Directory /home/datadir exists."
elif [ -e /home/datadir ]; then
  c1_msg="/home/datadir exists as a file, not a directory (create the directory with mkdir -p before moving)."
fi
add_check "Directory /home/datadir exists" "$c1_pass" 25 "$c1_msg"

# Check 2 (35 pts): /home/datadir/payload.json exists with exact original content
c2_pass=false
c2_msg="File /home/datadir/payload.json does not exist."
if [ -f /home/datadir/payload.json ]; then
  if [ "$(hash_of /home/datadir/payload.json)" = "$payload_hash" ]; then
    extra=$(find /home/datadir -mindepth 1 ! -path '/home/datadir/payload.json' 2>/dev/null || true)
    if [ -z "$extra" ]; then
      c2_pass=true
      c2_msg="/home/datadir/payload.json exists with exact original contents."
    else
      c2_msg="/home/datadir/ contains unexpected extra files."
    fi
  else
    c2_msg="/home/datadir/payload.json exists, but its contents do not match the original payload.json."
  fi
fi
add_check "File /home/datadir/payload.json exists with original contents" "$c2_pass" 35 "$c2_msg"

# Check 3 (20 pts): Original /home/payload.json was moved (not copied)
c3_pass=false
c3_msg="Original /home/payload.json still exists (use mv instead of cp)."
if [ ! -e /home/payload.json ] && [ "$c2_pass" = "true" ]; then
  c3_pass=true
  c3_msg="Original /home/payload.json was moved cleanly with no leftover copy."
elif [ ! -e /home/payload.json ]; then
  c3_msg="Original /home/payload.json is gone, but it has not landed intact at /home/datadir/payload.json."
fi
add_check "Original /home/payload.json was moved (no copy left behind)" "$c3_pass" 20 "$c3_msg"

# Check 4 (20 pts): Unrelated files remain untouched
c4_pass=false
c4_msg="One or more unrelated files were modified or removed."
if [ -f /home/notes.txt ] && [ "$(hash_of /home/notes.txt)" = "$notes_hash" ] &&
   [ -f /home/archive/other_payload.json ] && [ "$(hash_of /home/archive/other_payload.json)" = "$other_hash" ]; then
  c4_pass=true
  c4_msg="Unrelated files (/home/notes.txt and /home/archive/other_payload.json) remain untouched."
fi
add_check "Unrelated files remain untouched" "$c4_pass" 20 "$c4_msg"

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
