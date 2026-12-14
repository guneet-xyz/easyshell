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

out="/home/briefing.txt"
expected_hash="79052643cb7c7e26d8230eeb9aa7f1cd9942b879ca60981482cb576796cdcc4e"

# Check 1 (15 pts): /home/briefing.txt exists and has 4 lines
c1_pass=false
c1_msg="File /home/briefing.txt does not exist."
if [ -f "$out" ]; then
  line_count=$(wc -l < "$out" | tr -d ' ')
  if [ "$line_count" -eq 4 ]; then
    c1_pass=true
    c1_msg="/home/briefing.txt exists and has 4 briefing lines."
  else
    c1_msg="/home/briefing.txt has ${line_count} line(s); expected 4 (one per mission file in /home/missions/)."
  fi
fi
add_check "/home/briefing.txt exists with 4 briefing lines" "$c1_pass" 15 "$c1_msg"

# Check 2 (25 pts): Unquoted missions (01-nightshade, 02-moonpie) are formatted accurately
c2_pass=false
c2_msg="Create /home/briefing.txt with all 4 briefings first."
if [ -f "$out" ] && [ -s "$out" ]; then
  l1=$(sed -n '1p' "$out")
  l2=$(sed -n '2p' "$out")
  if [ "$l1" = "Agent Nightshade, your target is Kevin. You have until midnight." ] && \
     [ "$l2" = "Agent Moonpie, your target is Shellbeard. You have until Tuesday." ]; then
    c2_pass=true
    c2_msg="Missions 01 and 02 are formatted accurately."
  else
    c2_msg="Lines 1–2 do not match missions 01-nightshade.env and 02-moonpie.env (make sure you source each .env file with '.' in alphabetical order)."
  fi
fi
add_check "Unquoted missions (01 & 02) formatted accurately" "$c2_pass" 25 "$c2_msg"

# Check 3 (45 pts): Quoted/commented missions (03-duck, 04-bagel) and full byte-for-byte match
c3_pass=false
c3_msg="Create /home/briefing.txt first."
if [ -f "$out" ] && [ -s "$out" ]; then
  if [ "$(hash_of "$out")" = "$expected_hash" ]; then
    c3_pass=true
    c3_msg="All 4 briefings (including quoted spaces, single quotes, and comments) match byte-for-byte."
  elif grep -q '"' "$out" 2>/dev/null; then
    c3_msg="Literal quote characters appear in /home/briefing.txt! Source each file with '.' instead of parsing with grep/cut."
  else
    c3_msg="Lines 3–4 (or file formatting) do not match 03-duck.env and 04-bagel.env cleanly."
  fi
fi
add_check "Quoted & commented missions (03 & 04) match byte-for-byte" "$c3_pass" 45 "$c3_msg"

# Check 4 (15 pts): All 4 files in /home/missions/ remain untouched
c4_pass=false
env_bad=0
while IFS='|' read -r rel exp; do
  [ -n "$rel" ] || continue
  if [ ! -f "/home/missions/$rel" ] || [ "$(hash_of "/home/missions/$rel")" != "$exp" ]; then
    env_bad=$((env_bad + 1))
  fi
done <<'EOF'
01-nightshade.env|f5dee0a3bf52cd2e6441193ff82226d6d388d7edb92f81c8a6b27e9f3169cb34
02-moonpie.env|13f472906b8808606242459ec0fd4789723f5250fd71b43bab19697b158a9383
03-duck.env|c93527eb40b8dff4850fb0ac80a392fef368ecd261a4eb9528fd1745fa521025
04-bagel.env|ecf6d310dbef8b9ff0bf08b56db8f28bbcadb8219ada68dcfe71ee8fe215ecc5
EOF
if [ "$env_bad" -eq 0 ]; then
  c4_pass=true
  c4_msg="All 4 mission files in /home/missions/ remain completely intact."
else
  c4_msg="${env_bad} mission file(s) in /home/missions/ were modified or removed."
fi
add_check "All 4 files in /home/missions/ remain untouched" "$c4_pass" 15 "$c4_msg"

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
