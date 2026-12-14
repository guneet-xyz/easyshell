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

out="/home/fortunes.txt"
script="/home/fortune-teller.sh"
expected_out_hash="3083313225be0a929aeced5349f8bf1497e7f316ad4245cc7b53af1c0cab7288"
script_hash="9b0e8e3d87773999b9027277ca8570548b44ec16258dc55fc29b68a7d113fa00"

expected_fortunes=$(cat <<'EOF'
🔮 A pleasant surprise is waiting for you in your inbox.
🔮 Your next git push will go through on the first try.
🔮 Beware of anyone who says WARNING in all caps.
🔮 An ERROR in your past will turn out to be a feature.
🔮 The coffee machine will work today. Enjoy it while it lasts.
🔮 You will meet a stack trace that changes your life.
🔮 Grandma will finally share her secret ingredient.
🔮 Today is a great day to read standard error. Just not right now.
EOF
)

# Check 1 (20 pts): /home/fortunes.txt exists and is non-empty
c1_pass=false
c1_msg="File /home/fortunes.txt does not exist. Run: ./fortune-teller.sh > fortunes.txt 2>/dev/null"
if [ -f "$out" ]; then
  if [ -s "$out" ]; then
    c1_pass=true
    c1_msg="/home/fortunes.txt exists and is non-empty."
  else
    c1_msg="/home/fortunes.txt exists but is empty."
  fi
fi
add_check "Output file /home/fortunes.txt exists and is non-empty" "$c1_pass" 20 "$c1_msg"

# Check 2 (35 pts): All 8 genuine stdout fortunes are present (including ones mentioning WARNING/ERROR)
c2_pass=false
c2_msg="Create /home/fortunes.txt first."
if [ "$c1_pass" = "true" ]; then
  missing=0
  while IFS= read -r line; do
    if ! grep -Fxq -- "$line" "$out" 2>/dev/null; then
      missing=$((missing + 1))
    fi
  done <<EOF
$expected_fortunes
EOF
  if [ "$missing" -eq 0 ]; then
    c2_pass=true
    c2_msg="All 8 stdout fortunes (including ones mentioning WARNING and ERROR) are present."
  else
    c2_msg="Missing ${missing} of 8 stdout fortunes (don't filter with grep -v; separate streams by file descriptor)."
  fi
fi
add_check "All 8 stdout fortunes are present in /home/fortunes.txt" "$c2_pass" 35 "$c2_msg"

# Check 3 (30 pts): No stderr drama leaked and exact byte-for-byte match
c3_pass=false
c3_msg="Create /home/fortunes.txt first."
if [ "$c1_pass" = "true" ]; then
  if [ "$(hash_of "$out")" = "$expected_out_hash" ]; then
    c3_pass=true
    c3_msg="/home/fortunes.txt contains only stdout fortunes in exact order with zero stderr leakage."
  elif grep -qE 'crystal ball|Mercury|tarot|Kevin will text back|Senior Vice President' "$out" 2>/dev/null; then
    c3_msg="Standard error lines leaked into /home/fortunes.txt! Redirect stderr separately with 2>/dev/null instead of merging with 2>&1."
  else
    got_lines=$(wc -l < "$out" | tr -d ' ')
    c3_msg="/home/fortunes.txt does not match exact stdout (got ${got_lines} lines; expected 8 exact lines in order)."
  fi
fi
add_check "Zero stderr leakage and exact byte-for-byte match" "$c3_pass" 30 "$c3_msg"

# Check 4 (15 pts): /home/fortune-teller.sh remains untouched
c4_pass=false
c4_msg="Script /home/fortune-teller.sh was modified or removed."
if [ -f "$script" ] && [ "$(hash_of "$script")" = "$script_hash" ]; then
  c4_pass=true
  c4_msg="Script /home/fortune-teller.sh remains completely intact."
fi
add_check "Script /home/fortune-teller.sh remains untouched" "$c4_pass" 15 "$c4_msg"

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
