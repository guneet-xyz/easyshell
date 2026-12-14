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

out="/home/rush-hour.txt"
src="/home/access.log"
expected_src_sha="c152e0d95bdaa1d2c35755db2dbb5c59c62ace69dd24b25bafc68f3fdee287b9"
expected_hour="07"
expected_count="96"

# Check 1 (20 pts): /home/rush-hour.txt exists and has a single "<HH> <count>" line
c1_pass=false
c1_msg="File /home/rush-hour.txt does not exist."
got_hour=""
got_count=""
if [ -f "$out" ]; then
  if [ ! -s "$out" ]; then
    c1_msg="/home/rush-hour.txt exists but is empty."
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
      c1_msg="/home/rush-hour.txt should contain exactly one line, found ${line_count}."
    elif printf '%s\n' "$first_line" | grep -Eq '^[0-9] [0-9]+$'; then
      c1_msg="Hour must be two digits with a leading zero (e.g., 07 instead of 7); got '${first_line}'."
    elif printf '%s\n' "$first_line" | grep -Eq '^(0[0-9]|1[0-9]|2[0-3]) [0-9]+$'; then
      got_hour=$(printf '%s\n' "$first_line" | awk '{print $1}')
      got_count=$(printf '%s\n' "$first_line" | awk '{print $2}')
      c1_pass=true
      c1_msg="/home/rush-hour.txt is formatted as '<HH> <count>'."
    elif printf '%s\n' "$first_line" | grep -Eq '^db8 '; then
      c1_msg="Got '${first_line}' — splitting the whole line on ':' captures IPv6 address segments; extract the hour from timestamp field \$4."
    else
      c1_msg="Expected '<HH> <count>' (e.g., '21 1337'), got '${first_line}'."
    fi
  fi
fi
add_check "Output /home/rush-hour.txt uses two-digit '<HH> <count>' format" "$c1_pass" 20 "$c1_msg"

# Check 2 (35 pts): Busiest hour is identified accurately (aggregating days + earliest tie-break)
c2_pass=false
c2_msg="Cannot verify busiest hour until /home/rush-hour.txt has valid '<HH> <count>' format."
if [ "$c1_pass" = "true" ]; then
  if [ "$got_hour" = "$expected_hour" ]; then
    c2_pass=true
    c2_msg="Correctly identified the busiest UTC hour (${expected_hour}) across all days with earliest-hour tie-breaking."
  elif [ "$got_hour" = "21" ]; then
    c2_msg="Hour 21 ties for the busiest hour, but on a tie the earliest hour must win (use sort -k1,1nr -k2,2n)."
  elif [ "$got_hour" = "03" ]; then
    c2_msg="Hour 03 has the single biggest day-hour spike, but requests must be summed per hour-of-day across all days."
  else
    c2_msg="Hour '${got_hour}' is not the busiest UTC hour across all days in /home/access.log."
  fi
fi
add_check "Busiest UTC hour is correct (multi-day aggregation & earliest tie-break)" "$c2_pass" 35 "$c2_msg"

# Check 3 (30 pts): Request count for the busiest hour is exact
c3_pass=false
c3_msg="Cannot verify request count until /home/rush-hour.txt has valid '<HH> <count>' format."
if [ "$c1_pass" = "true" ]; then
  if [ "$got_hour" = "$expected_hour" ] && [ "$got_count" = "$expected_count" ]; then
    c3_pass=true
    c3_msg="Request count (${expected_count}) matches /home/access.log."
  elif [ "$got_count" = "$expected_count" ]; then
    c3_msg="Request count (${got_count}) matches the peak total, but the reported hour (${got_hour}) is wrong."
  else
    c3_msg="Request count ${got_count} does not match the busiest hour's total across all days."
  fi
fi
add_check "Busiest hour request count is exact" "$c3_pass" 30 "$c3_msg"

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
