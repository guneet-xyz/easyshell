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

out="/home/tampered.txt"
expected=$(cat <<'EOF'
changelog.txt
install.sh
themes.txt
EOF
)
expected_tree_hash="25e4b1484653813609904a97cdecd83a1f07134f54a53cf2bc5beaa1ef2e96db"

# Check 1 (20 pts): /home/tampered.txt exists and is non-empty
c1_pass=false
c1_msg="File /home/tampered.txt does not exist."
raw_lines=""
if [ -f "$out" ]; then
  raw_lines=$(sed '/^[[:space:]]*$/d' "$out" 2>/dev/null || true)
  if [ -n "$raw_lines" ]; then
    c1_pass=true
    c1_msg="/home/tampered.txt exists and is non-empty."
  else
    c1_msg="/home/tampered.txt exists but is empty."
  fi
fi
add_check "Output file /home/tampered.txt exists and is non-empty" "$c1_pass" 20 "$c1_msg"

# Check 2 (35 pts): All 3 tampered filenames listed cleanly (without ': FAILED' suffix)
c2_pass=false
c2_msg="Cannot verify tampered filenames until /home/tampered.txt is non-empty."
if [ "$c1_pass" = "true" ]; then
  if printf '%s\n' "$raw_lines" | grep -q ': FAILED'; then
    c2_msg="/home/tampered.txt still includes ': FAILED' suffixes; strip them with sed 's/: FAILED\$//'."
  else
    missing=0
    while IFS= read -r exp_name; do
      if ! printf '%s\n' "$raw_lines" | grep -Fxq -- "$exp_name"; then
        missing=$((missing + 1))
      fi
    done <<EOF
$expected
EOF
    if [ "$missing" -eq 0 ]; then
      c2_pass=true
      c2_msg="All 3 tampered files (changelog.txt, install.sh, themes.txt) are listed cleanly."
    else
      c2_msg="Missing ${missing} of 3 tampered filename(s) in /home/tampered.txt (list bare filenames like install.sh)."
    fi
  fi
fi
add_check "All 3 tampered filenames listed cleanly" "$c2_pass" 35 "$c2_msg"

# Check 3 (25 pts): No valid files (like FAILED-experiments.txt), unlisted decoys, or duplicates included
c3_pass=false
c3_msg="Cannot check for false positives until /home/tampered.txt is non-empty."
if [ "$c1_pass" = "true" ]; then
  line_count=$(printf '%s\n' "$raw_lines" | wc -l | tr -d ' ')
  unique_sorted=$(printf '%s\n' "$raw_lines" | LC_ALL=C sort -u)
  unique_count=$(printf '%s\n' "$unique_sorted" | wc -l | tr -d ' ')
  extras=0
  while IFS= read -r got_name; do
    if ! printf '%s\n' "$expected" | grep -Fxq -- "$got_name"; then
      extras=$((extras + 1))
    fi
  done <<EOF
$unique_sorted
EOF
  if printf '%s\n' "$raw_lines" | grep -q 'FAILED-experiments.txt'; then
    c3_msg="FAILED-experiments.txt passed its checksum (status OK) and was falsely flagged! Anchor your filter to ': FAILED\$'."
  elif printf '%s\n' "$raw_lines" | grep -qE 'free-ram\.exe|claim-your-prize\.txt|SHA256SUMS'; then
    c3_msg="/home/tampered.txt includes unlisted files (check only files listed in SHA256SUMS using sha256sum -c SHA256SUMS)."
  elif [ "$extras" -gt 0 ]; then
    c3_msg="/home/tampered.txt contains ${extras} unexpected entry/entries."
  elif [ "$line_count" -ne "$unique_count" ]; then
    c3_msg="/home/tampered.txt contains duplicate entries."
  else
    c3_pass=true
    c3_msg="No valid files, unlisted decoys, or duplicates included."
  fi
fi
add_check "No valid files, unlisted files, or duplicates included" "$c3_pass" 25 "$c3_msg"

# Check 4 (20 pts): Sorted alphabetically and /home/downloads/ remains untouched
c4_pass=false
if [ ! -d /home/downloads ]; then
  c4_msg="Directory /home/downloads is missing!"
else
  got_tree_hash=$(cd /home/downloads && find . -type f | sed 's|^\./||' | LC_ALL=C sort | while IFS= read -r f; do
    printf '%s|%s\n' "$f" "$(sha256sum "$f" | awk '{print $1}')"
  done | sha256sum | awk '{print $1}')
  if [ "$got_tree_hash" != "$expected_tree_hash" ]; then
    c4_msg="Files inside /home/downloads/ were modified or removed."
  elif [ "$c1_pass" != "true" ] || [ "$c2_pass" != "true" ] || [ "$c3_pass" != "true" ]; then
    c4_msg="/home/downloads/ is intact, but sort order requires the exact 3 tampered filenames."
  else
    sorted_raw=$(printf '%s\n' "$raw_lines" | LC_ALL=C sort)
    if [ "$raw_lines" = "$sorted_raw" ]; then
      c4_pass=true
      c4_msg="Filenames in /home/tampered.txt are sorted alphabetically and /home/downloads/ remains intact."
    else
      c4_msg="Filenames in /home/tampered.txt are not sorted alphabetically (pipe through sort)."
    fi
  fi
fi
add_check "Entries sorted alphabetically and /home/downloads/ untouched" "$c4_pass" 20 "$c4_msg"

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
