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

out="/home/actions.txt"
sig="/home/signals.txt"
expected_hash="bde4ee25d06a5ba9e94f4611ce35791f5eefe1aeb73d2cf5436c9dbc50c9bd11"
sig_hash="69dd0ff91873edec31f43f97b10a0b36a9aad1a83fe367383b41db9c8efe0d99"

# Check 1 (15 pts): /home/actions.txt exists and has 8 lines
c1_pass=false
c1_msg="File /home/actions.txt does not exist."
if [ -f "$out" ]; then
  lines=$(wc -l < "$out" | tr -d ' ')
  if [ "$lines" -eq 8 ]; then
    c1_pass=true
    c1_msg="/home/actions.txt exists and has all 8 translated actions."
  else
    c1_msg="/home/actions.txt has ${lines} line(s); expected 8 (make sure unknown colours like purple/Red/GREEN hit the *) fallback instead of being skipped)."
  fi
fi
add_check "/home/actions.txt exists with 8 action lines" "$c1_pass" 15 "$c1_msg"

# Check 2 (30 pts): Valid lowercase signals (lines 1, 2, 3, 7, 8) map to STOP, GO, SLOW DOWN
c2_pass=false
c2_msg="Create /home/actions.txt first."
if [ -f "$out" ] && [ -s "$out" ]; then
  l1=$(sed -n '1p' "$out")
  l2=$(sed -n '2p' "$out")
  l3=$(sed -n '3p' "$out")
  l7=$(sed -n '7p' "$out")
  l8=$(sed -n '8p' "$out")
  if [ "$l1" = "STOP" ] && [ "$l2" = "GO" ] && [ "$l3" = "SLOW DOWN" ] && [ "$l7" = "GO" ] && [ "$l8" = "SLOW DOWN" ]; then
    c2_pass=true
    c2_msg="Valid lowercase signals (red, green, yellow) are mapped accurately."
  else
    c2_msg="Valid lowercase signals (red -> STOP, yellow -> SLOW DOWN, green -> GO) do not match on lines 1, 2, 3, 7, 8."
  fi
fi
add_check "Valid lowercase signals mapped to STOP, SLOW DOWN, GO" "$c2_pass" 30 "$c2_msg"

# Check 3 (40 pts): Case-sensitive fallback (purple, Red, GREEN -> CALL A MECHANIC) & exact match
c3_pass=false
c3_msg="Create /home/actions.txt first."
if [ -f "$out" ] && [ -s "$out" ]; then
  if [ "$(hash_of "$out")" = "$expected_hash" ]; then
    c3_pass=true
    c3_msg="All 8 signals (including purple, Red, and GREEN -> CALL A MECHANIC) match byte-for-byte."
  else
    l5=$(sed -n '5p' "$out")
    l6=$(sed -n '6p' "$out")
    if [ "$l5" = "STOP" ] || [ "$l6" = "GO" ]; then
      c3_msg="Matching must be case-sensitive! 'Red' and 'GREEN' must map to CALL A MECHANIC (do not lowercase the input)."
    else
      c3_msg="Fallback lines (purple, Red, GREEN -> CALL A MECHANIC) or formatting do not match byte-for-byte."
    fi
  fi
fi
add_check "Case-sensitive fallback & full output match byte-for-byte" "$c3_pass" 40 "$c3_msg"

# Check 4 (15 pts): /home/signals.txt remains untouched
c4_pass=false
c4_msg="Input file /home/signals.txt was modified or removed."
if [ -f "$sig" ] && [ "$(hash_of "$sig")" = "$sig_hash" ]; then
  c4_pass=true
  c4_msg="Input file /home/signals.txt remains completely intact."
fi
add_check "Input file /home/signals.txt remains untouched" "$c4_pass" 15 "$c4_msg"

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
