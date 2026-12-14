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

out="/home/ledger.csv"
src="/home/scores.csv"
expected_src_sha="7f071e8e6bb5250933e862867bec30abba87a16230183277b80b176484d11381"
expected_header="student,Baking,Knife Skills,Plating,Seafood,Souffles,Soups"
expected_rows=$(cat <<'EOF'
Alice,83,90,74,59,-,-
Brenda,92,-,85,79,-,-
Captain Shellbeard,2,97,-,100,-,-
Dave,0,-,38,40,-,49
Kevin,55,-,-,-,0,61
Marco,71,88,80,-,-,70
Priya,97,-,-,-,93,88
The Intern,3,0,100,-,-,-
Zoe,81,77,-,66,-,-
EOF
)

# Check 1 (15 pts): Output file exists and is non-empty
c1_pass=false
c1_msg="File /home/ledger.csv does not exist."
raw_lines=""
if [ -f "$out" ]; then
  raw_lines=$(sed '/^[[:space:]]*$/d' "$out" 2>/dev/null || true)
  if [ -n "$raw_lines" ]; then
    c1_pass=true
    c1_msg="/home/ledger.csv exists and is non-empty."
  else
    c1_msg="/home/ledger.csv exists but is empty."
  fi
fi
add_check "Output file /home/ledger.csv exists and is non-empty" "$c1_pass" 15 "$c1_msg"

# Check 2 (25 pts): Header row lists student followed by alphabetically sorted subjects
c2_pass=false
c2_msg="Cannot verify header until /home/ledger.csv is non-empty."
if [ "$c1_pass" = "true" ]; then
  first_line=$(printf '%s\n' "$raw_lines" | sed -n '1p')
  if [ "$first_line" = "$expected_header" ]; then
    c2_pass=true
    c2_msg="Header row matches student followed by all 6 subjects sorted alphabetically."
  else
    c2_msg="Header row mismatch (expected: ${expected_header}; got: ${first_line})."
  fi
fi
add_check "Header row contains student plus alphabetically sorted subjects" "$c2_pass" 25 "$c2_msg"

# Check 3 (45 pts): All 9 student rows match sorted order, missing '-', and zero '0' scores
c3_pass=false
c3_msg="Cannot verify pivoted rows until /home/ledger.csv is non-empty."
if [ "$c1_pass" = "true" ]; then
  got_rows=$(printf '%s\n' "$raw_lines" | sed '1d')
  if [ "$got_rows" = "$expected_rows" ]; then
    c3_pass=true
    c3_msg="All 9 student rows match exact pivoted scores, '-' placeholders, and '0' scores."
  else
    row_count=$(printf '%s\n' "$got_rows" | sed '/^$/d' | wc -l | tr -d ' ')
    if [ "$row_count" -ne 9 ]; then
      c3_msg="Expected 9 student rows after the header, found ${row_count}."
    elif printf '%s\n' "$got_rows" | grep -Eq ',,|,$'; then
      c3_msg="Found empty CSV cells; missing student/subject scores must be printed as '-'."
    elif ! printf '%s\n' "$got_rows" | grep -q '^Dave,0,'; then
      c3_msg="Zero scores were not preserved as 0 (check awk '(k in score)' instead of falsy 'score[k]')."
    else
      c3_msg="Pivoted student rows do not match expected table (check alphabetical student order and column alignment)."
    fi
  fi
fi
add_check "All 9 student rows match pivoted scores, '-' placeholders, and 0 scores" "$c3_pass" 45 "$c3_msg"

# Check 4 (15 pts): Original /home/scores.csv is intact
c4_pass=false
c4_msg="Original /home/scores.csv is missing."
if [ -f "$src" ]; then
  got_sha=$(sha256sum "$src" | awk '{print $1}')
  if [ "$got_sha" = "$expected_src_sha" ]; then
    c4_pass=true
    c4_msg="Original /home/scores.csv is intact."
  else
    c4_msg="Original /home/scores.csv was modified; leave input fixtures untouched."
  fi
fi
add_check "Original /home/scores.csv is preserved intact" "$c4_pass" 15 "$c4_msg"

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
