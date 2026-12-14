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

out="/home/status-report.txt"
src="/home/access.log"
expected_src_sha="efa127b88bac3ea83075d8002be565305ea0e9b0e712fe3660860f6f6618f359"
expected_out_sha="fec74cdf2015e83f52801c402a12503753a7725e2e84e22f700f863cac95885c"
expected_codes="200 201 204 301 304 401 404 418 429 500 502 503"

# Check 1 (20 pts): /home/status-report.txt exists and every line has "<status> <count>" format
c1_pass=false
c1_msg="File /home/status-report.txt does not exist."
if [ -f "$out" ]; then
  if [ ! -s "$out" ]; then
    c1_msg="/home/status-report.txt exists but is empty."
  else
    bad_lines=0
    padded_lines=0
    line_count=0
    while IFS= read -r line || [ -n "$line" ]; do
      line_count=$((line_count + 1))
      if printf '%s\n' "$line" | grep -Eq '^[[:space:]]+[0-9]+[[:space:]]+[0-9]{3}$'; then
        padded_lines=$((padded_lines + 1))
      fi
      if ! printf '%s\n' "$line" | grep -Eq '^[1-5][0-9]{2} [0-9]+$'; then
        bad_lines=$((bad_lines + 1))
      fi
    done < "$out"
    if [ "$padded_lines" -gt 0 ]; then
      c1_msg="Found uniq -c style '<count> <status>' lines; swap columns to '<status> <count>' with no leading spaces."
    elif [ "$bad_lines" -gt 0 ]; then
      c1_msg="/home/status-report.txt has ${bad_lines} line(s) not matching '<3-digit-status> <count>'."
    else
      c1_pass=true
      c1_msg="/home/status-report.txt exists with ${line_count} well-formatted status lines."
    fi
  fi
fi
add_check "Output /home/status-report.txt uses '<status> <count>' format" "$c1_pass" 20 "$c1_msg"

# Check 2 (35 pts): Exact set of status codes present and sorted ascending
c2_pass=false
c2_msg="Cannot verify status codes until /home/status-report.txt is properly formatted."
if [ "$c1_pass" = "true" ]; then
  got_codes=$(awk '{print $1}' "$out" | tr '\n' ' ' | sed 's/ $//')
  sorted_codes=$(awk '{print $1}' "$out" | sort -n | uniq | tr '\n' ' ' | sed 's/ $//')
  if [ "$got_codes" = "$expected_codes" ]; then
    c2_pass=true
    c2_msg="All 12 status codes (including 418) are present in ascending numerical order."
  elif [ "$sorted_codes" = "$expected_codes" ]; then
    c2_msg="All expected status codes are present, but they are not sorted ascending (or contain duplicates)."
  else
    c2_msg="Status code list does not match the HTTP status field (\$9) in /home/access.log."
  fi
fi
add_check "All status codes are present and sorted ascending" "$c2_pass" 35 "$c2_msg"

# Check 3 (30 pts): Exact request counts for every status code
c3_pass=false
c3_msg="Cannot verify counts until all status codes are present in ascending order."
if [ "$c2_pass" = "true" ]; then
  got_sha=$(awk '{print}' "$out" | sha256sum | awk '{print $1}')
  if [ "$got_sha" = "$expected_out_sha" ]; then
    c3_pass=true
    c3_msg="All HTTP status counts match /home/access.log exactly."
  else
    c3_msg="One or more status counts are wrong (make sure you count only field \$9, not 3-digit paths or byte sizes)."
  fi
fi
add_check "Status code request counts are exact" "$c3_pass" 30 "$c3_msg"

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
