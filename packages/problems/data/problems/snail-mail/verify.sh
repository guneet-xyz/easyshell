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

out="/home/slowest.txt"
src="/home/access.log"
expected_src_sha="c37bb577296ac00ce4d08a617e57c6ec4e40f02696a6da0ad537957c1072142f"
expected_out_sha="ab45aa4eeeb420dc7b98547a921f65fb8b4bcbd6a879ca518d492872553981b2"
expected_ms="12000 10500 9950 4200 4200"

# Check 1 (20 pts): /home/slowest.txt exists with 5 lines formatted as "<ms> <METHOD> <path>"
c1_pass=false
c1_msg="File /home/slowest.txt does not exist."
if [ -f "$out" ]; then
  if [ ! -s "$out" ]; then
    c1_msg="/home/slowest.txt exists but is empty."
  else
    line_count=0
    bad_lines=0
    quote_lines=0
    while IFS= read -r line || [ -n "$line" ]; do
      line_count=$((line_count + 1))
      clean=$(printf '%s' "$line" | tr -d '\r')
      if printf '%s\n' "$clean" | grep -q '"'; then
        quote_lines=$((quote_lines + 1))
      fi
      if ! printf '%s\n' "$clean" | grep -Eq '^[0-9]+ [A-Z]+ /[^[:space:]]*$'; then
        bad_lines=$((bad_lines + 1))
      fi
    done < "$out"
    if [ "$quote_lines" -gt 0 ]; then
      c1_msg="Found double quotes in /home/slowest.txt; strip the leading '\"' from the HTTP method (e.g., substr(\$6, 2))."
    elif [ "$bad_lines" -gt 0 ]; then
      c1_msg="/home/slowest.txt has ${bad_lines} line(s) not matching '<ms> <METHOD> <path>'."
    elif [ "$line_count" -ne 5 ]; then
      c1_msg="Expected 5 lines in /home/slowest.txt, found ${line_count}."
    else
      c1_pass=true
      c1_msg="/home/slowest.txt has 5 properly formatted '<ms> <METHOD> <path>' lines."
    fi
  fi
fi
add_check "Output /home/slowest.txt has 5 '<ms> <METHOD> <path>' lines" "$c1_pass" 20 "$c1_msg"

# Check 2 (35 pts): Top 5 latencies are numerically sorted descending
c2_pass=false
c2_msg="Cannot verify latencies until /home/slowest.txt has 5 valid lines."
if [ "$c1_pass" = "true" ]; then
  got_ms=$(awk '{print $1}' "$out" | tr '\n' ' ' | sed 's/ $//')
  if [ "$got_ms" = "$expected_ms" ]; then
    c2_pass=true
    c2_msg="Top 5 response times are numerically accurate and ordered slowest first."
  else
    c2_msg="Response times (${got_ms}) do not match the 5 slowest requests in numeric descending order (use numeric sort -n, not text sort)."
  fi
fi
add_check "Top 5 latencies are numerically sorted descending" "$c2_pass" 35 "$c2_msg"

# Check 3 (30 pts): Exact 5 requests match including query strings and stable log-order tie-breaking
c3_pass=false
c3_msg="Cannot verify exact entries and tie-breaking until the top 5 latencies are correct."
if [ "$c2_pass" = "true" ]; then
  got_sha=$(awk '{sub(/\r$/, ""); print}' "$out" | sha256sum | awk '{print $1}')
  if [ "$got_sha" = "$expected_out_sha" ]; then
    c3_pass=true
    c3_msg="All 5 slowest requests match verbatim with stable log-order tie-breaking."
  else
    c3_msg="Latencies match, but the tied 4200 ms entries or paths differ — use stable sort (sort -s -k1,1nr) so ties keep their original log order, and keep query strings intact."
  fi
fi
add_check "Exact top 5 entries preserve query strings and stable log order on ties" "$c3_pass" 30 "$c3_msg"

# Check 4 (15 pts): Original /home/access.log is preserved intact
c4_pass=false
c4_msg="Original /home/access.log is missing."
if [ -f "$src" ]; then
  got_src_sha=$(sha256sum "$src" | awk '{print $1}')
  if [ "$got_src_sha" = "$expected_src_sha" ]; then
    c4_pass=true
    c4_msg="Original /home/access.log is intact."
  else
    c4_msg="Original /home/access.log was modified; leave input fixtures untouched."
  fi
fi
add_check "Original /home/access.log is preserved intact" "$c4_pass" 15 "$c4_msg"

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
