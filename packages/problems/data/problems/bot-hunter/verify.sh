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

out="/home/bots.txt"
src="/home/access.log"
expected_src_sha="b3653ff0e66d42177398fac63dc292f9fcbd4ced9f75095530744c56ad022e79"
expected_out_sha="db62da1477fbc2a5d26ff940818f6ba6d2b9ffa7e782118dbe88e265fb53b38f"

# Check 1 (20 pts): /home/bots.txt exists with one unique IPv4/IPv6 address per line
c1_pass=false
c1_msg="File /home/bots.txt does not exist."
line_count=0
if [ -f "$out" ]; then
  if [ ! -s "$out" ]; then
    c1_msg="/home/bots.txt exists but is empty."
  else
    bad_lines=0
    while IFS= read -r line || [ -n "$line" ]; do
      line_count=$((line_count + 1))
      clean=$(printf '%s' "$line" | tr -d '\r')
      if ! printf '%s\n' "$clean" | grep -Eq '^([0-9]+\.[0-9]+\.[0-9]+\.[0-9]+|[0-9A-Fa-f:]+:[0-9A-Fa-f:]+)$'; then
        bad_lines=$((bad_lines + 1))
      fi
    done < "$out"
    uniq_count=$(awk '{sub(/\r$/, ""); print}' "$out" | LC_ALL=C sort -u | wc -l | tr -d ' ')
    if [ "$bad_lines" -gt 0 ]; then
      c1_msg="/home/bots.txt contains ${bad_lines} line(s) that are not bare IPv4/IPv6 addresses."
    elif [ "$line_count" -ne "$uniq_count" ]; then
      c1_msg="/home/bots.txt contains duplicate IP addresses (${line_count} lines, ${uniq_count} unique); finish with sort -u."
    else
      c1_pass=true
      c1_msg="/home/bots.txt contains ${line_count} unique IP address(es)."
    fi
  fi
fi
add_check "Output /home/bots.txt lists unique IPv4/IPv6 addresses" "$c1_pass" 20 "$c1_msg"

# Check 2 (35 pts): Exact bot IP set detected with zero false positives
c2_pass=false
c2_msg="Cannot verify bot set until /home/bots.txt contains unique IP addresses."
if [ "$c1_pass" = "true" ]; then
  sorted_sha=$(awk '{sub(/\r$/, ""); print}' "$out" | LC_ALL=C sort -u | sha256sum | awk '{print $1}')
  if [ "$sorted_sha" = "$expected_out_sha" ]; then
    c2_pass=true
    c2_msg="All 5 bot IP addresses (IPv4 and IPv6) detected with zero false positives."
  elif grep -qx '198\.51\.100\.42' "$out"; then
    c2_msg="You banned Grandma (198.51.100.42)! Count requests per calendar minute, not across the entire log."
  elif grep -qx '203\.0\.113\.20' "$out"; then
    c2_msg="203.0.113.20 made exactly 20 requests in a minute, which is still human — use strictly > 20 (not >= 20)."
  elif grep -qx '192\.0\.2\.77' "$out"; then
    c2_msg="192.0.2.77 made 12 requests at 03:17 on three different days — include the full date (DD/Mon/YYYY:HH:MM) in your minute key."
  elif grep -qx '198\.51\.100\.30' "$out"; then
    c2_msg="198.51.100.30 split 30 requests across 03:59 and 04:00 (15 each) — bucket strictly by calendar minute."
  else
    c2_msg="The set of bot IPs in /home/bots.txt does not match the clients with > 20 requests in a single calendar minute."
  fi
fi
add_check "Exact set of bot IPs detected with zero false positives" "$c2_pass" 35 "$c2_msg"

# Check 3 (30 pts): Bot IPs are sorted in plain byte order (LC_ALL=C sort)
c3_pass=false
c3_msg="Cannot verify sort order until the exact set of bot IPs is detected."
if [ "$c2_pass" = "true" ]; then
  got_sha=$(awk '{sub(/\r$/, ""); print}' "$out" | sha256sum | awk '{print $1}')
  if [ "$got_sha" = "$expected_out_sha" ]; then
    c3_pass=true
    c3_msg="Bot IPs in /home/bots.txt are sorted in plain byte order (10.0.0.10 before 10.0.0.9)."
  else
    c3_msg="All 5 bot IPs are present, but not sorted in plain text order (use plain sort / LC_ALL=C sort so 10.0.0.10 comes before 10.0.0.9)."
  fi
fi
add_check "Bot IPs in /home/bots.txt are sorted in plain text order" "$c3_pass" 30 "$c3_msg"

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
