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

out="/home/top-songs.txt"
src="/home/plays.log"
expected_src_sha="c9f4f2e0189fbaa89f6d65d3a3c59e69d6a9664787ac45fa9dc978752baa7299"
expected_out=$(cat <<'EOF'
18 Reptilia
14 7 Rings
14 Bohemian Rhapsody
EOF
)

# Check 1 (15 pts): Output file exists and contains exactly 3 lines
c1_pass=false
c1_msg="File /home/top-songs.txt does not exist."
if [ -f "$out" ]; then
  if [ ! -s "$out" ]; then
    c1_msg="/home/top-songs.txt exists but is empty."
  else
    got_lines=$(wc -l < "$out" | tr -d ' ')
    if [ "$got_lines" -eq 3 ]; then
      c1_pass=true
      c1_msg="/home/top-songs.txt exists and contains exactly 3 lines."
    else
      c1_msg="/home/top-songs.txt must contain exactly 3 lines (found ${got_lines}). Remember to pipe through head -n 3."
    fi
  fi
fi
add_check "Output file /home/top-songs.txt exists and contains 3 lines" "$c1_pass" 15 "$c1_msg"

# Check 2 (20 pts): Every line matches "<count> <title>" with no leading spaces
c2_pass=false
c2_msg="Cannot check line format until /home/top-songs.txt has 3 lines."
if [ "$c1_pass" = "true" ]; then
  bad_fmt=$(grep -Evc '^[0-9]+ [^ ].*$' "$out" || true)
  if [ "$bad_fmt" -eq 0 ]; then
    c2_pass=true
    c2_msg="All 3 lines follow '<count> <title>' format with no leading spaces."
  else
    c2_msg="Lines must match '<count> <title>' with no leading whitespace (strip uniq -c padding with sed 's/^ *//')."
  fi
fi
add_check "Lines formatted as '<count> <title>' with no leading spaces" "$c2_pass" 20 "$c2_msg"

# Check 3 (50 pts): Exact top 3 songs, counts, and alphabetical tie-break
c3_pass=false
c3_msg="Cannot verify top 3 ranking until /home/top-songs.txt has 3 lines."
if [ "$c1_pass" = "true" ]; then
  got_content=$(cat "$out")
  if [ "$got_content" = "$expected_out" ]; then
    c3_pass=true
    c3_msg="Top 3 songs and byte-order tie-breaks match exactly."
  else
    c3_msg="Ranking does not match expected top 3 (use numeric reverse sort on count and ascending byte-order tie-break on title: sort -k1,1nr -k2)."
  fi
fi
add_check "Top 3 songs, play counts, and tie-breaks match exactly" "$c3_pass" 50 "$c3_msg"

# Check 4 (15 pts): Original /home/plays.log is intact
c4_pass=false
c4_msg="Original /home/plays.log is missing."
if [ -f "$src" ]; then
  got_sha=$(sha256sum "$src" | awk '{print $1}')
  if [ "$got_sha" = "$expected_src_sha" ]; then
    c4_pass=true
    c4_msg="Original /home/plays.log is intact."
  else
    c4_msg="Original /home/plays.log was modified; leave input fixtures untouched."
  fi
fi
add_check "Original /home/plays.log is preserved intact" "$c4_pass" 15 "$c4_msg"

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
