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

out="/home/top-5xx.txt"
src="/home/access.log"
expected_src_sha="2e13017bbc9e02e9cb3f5960a80dc8b1d880338fe90be5e4fe3d5af182761054"
expected_path="/api/search"

# Check 1 (25 pts): /home/top-5xx.txt exists and contains a single clean endpoint path
c1_pass=false
c1_msg="File /home/top-5xx.txt does not exist."
got_path=""
if [ -f "$out" ]; then
  if [ ! -s "$out" ]; then
    c1_msg="/home/top-5xx.txt exists but is empty."
  else
    line_count=0
    first_line=""
    while IFS= read -r line || [ -n "$line" ]; do
      line_count=$((line_count + 1))
      if [ "$line_count" -eq 1 ]; then
        first_line=$(printf '%s' "$line" | tr -d '\r')
      fi
    done < "$out"
    if [ "$line_count" -ne 1 ]; then
      c1_msg="/home/top-5xx.txt should contain only a single endpoint path line, found ${line_count} lines."
    elif printf '%s\n' "$first_line" | grep -q '?'; then
      c1_msg="Path '${first_line}' still includes a query string; strip everything from '?' onward."
    elif ! printf '%s\n' "$first_line" | grep -Eq '^/[^[:space:]]*$'; then
      c1_msg="Expected a single clean path starting with '/' (no count prefix or extra columns), got '${first_line}'."
    else
      got_path="$first_line"
      c1_pass=true
      c1_msg="/home/top-5xx.txt contains a clean endpoint path."
    fi
  fi
fi
add_check "Output /home/top-5xx.txt contains a clean endpoint path" "$c1_pass" 25 "$c1_msg"

# Check 2 (60 pts): Guilty 5xx endpoint is identified accurately
c2_pass=false
c2_msg="Cannot verify guilty endpoint until /home/top-5xx.txt contains a single clean path."
if [ "$c1_pass" = "true" ]; then
  if [ "$got_path" = "$expected_path" ]; then
    c2_pass=true
    c2_msg="Correctly identified ${expected_path} as the endpoint with the most 5xx server errors."
  elif [ "$got_path" = "/wp-admin" ] || [ "$got_path" = "/wp-login.php" ] || [ "$got_path" = "/api/admin" ]; then
    c2_msg="Got '${got_path}', which is dominated by 4xx client errors; count only 5xx (500-599) server errors."
  elif [ "$got_path" = "/api/feed" ]; then
    c2_msg="Got '/api/feed', which leads in HTTP 500 only — make sure you include all 5xx status codes (500, 502, 503, 504, ...)."
  elif [ "$got_path" = "/api/upload" ]; then
    c2_msg="Got '/api/upload' — did you forget to strip '?query' strings before grouping paths?"
  elif [ "$got_path" = "/api/posts/500" ]; then
    c2_msg="Got '/api/posts/500' — check strictly the HTTP status field (\$9), not 500-byte response sizes."
  else
    c2_msg="Endpoint '${got_path}' does not have the most 5xx server errors in /home/access.log."
  fi
fi
add_check "Top 5xx server-error endpoint is accurate" "$c2_pass" 60 "$c2_msg"

# Check 3 (15 pts): Original /home/access.log is preserved intact
c3_pass=false
c3_msg="Original /home/access.log is missing."
if [ -f "$src" ]; then
  got_src_sha=$(sha256sum "$src" | awk '{print $1}')
  if [ "$got_src_sha" = "$expected_src_sha" ]; then
    c3_pass=true
    c3_msg="Original /home/access.log is intact."
  else
    c3_msg="Original /home/access.log was modified; leave input fixtures untouched."
  fi
fi
add_check "Original /home/access.log is preserved intact" "$c3_pass" 15 "$c3_msg"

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
