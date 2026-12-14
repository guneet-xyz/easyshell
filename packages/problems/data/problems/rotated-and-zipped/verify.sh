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

out="/home/not-found-count.txt"
expected_total=91
plain_only=31
grep_decoy=109

# Check 1 (20 pts): /home/not-found-count.txt exists and contains a single non-negative integer
c1_pass=false
c1_msg="File /home/not-found-count.txt does not exist."
trimmed=""
if [ -f "$out" ]; then
  if [ ! -s "$out" ]; then
    c1_msg="/home/not-found-count.txt exists but is empty."
  else
    line_count=0
    first_line=""
    while IFS= read -r line || [ -n "$line" ]; do
      line_count=$((line_count + 1))
      if [ "$line_count" -eq 1 ]; then
        first_line="$line"
      fi
    done < "$out"
    trimmed=$(printf '%s' "$first_line" | tr -d ' \t\r')
    if [ "$line_count" -ne 1 ]; then
      c1_msg="/home/not-found-count.txt should contain a single integer total, found ${line_count} lines."
    elif ! printf '%s\n' "$trimmed" | grep -Eq '^[0-9]+$'; then
      c1_msg="/home/not-found-count.txt must contain only an integer count, got '${first_line}'."
    else
      c1_pass=true
      c1_msg="/home/not-found-count.txt exists with a single integer value."
    fi
  fi
fi
add_check "Output /home/not-found-count.txt contains a single integer" "$c1_pass" 20 "$c1_msg"

# Check 2 (65 pts): Total 404 count across all plain-text and gzipped logs is exact
c2_pass=false
c2_msg="Cannot verify 404 count until /home/not-found-count.txt contains a single integer."
if [ "$c1_pass" = "true" ]; then
  if [ "$trimmed" -eq "$expected_total" ]; then
    c2_pass=true
    c2_msg="Total 404 count (${expected_total}) across all plain-text and gzipped rotated logs is exact."
  elif [ "$trimmed" -eq "$plain_only" ]; then
    c2_msg="Got ${trimmed}, which counts only plain-text logs (access.log and access.log.1) — include the gzipped access.log.*.gz archives with zcat."
  elif [ "$trimmed" -eq "$grep_decoy" ]; then
    c2_msg="Got ${trimmed}, which includes 404-byte responses or 404 ms latencies — filter strictly on HTTP status field \$9 == 404."
  else
    c2_msg="Got ${trimmed}, which does not match the total number of HTTP 404 responses across all /home/access.log* files."
  fi
fi
add_check "Total HTTP 404 count across plain and gzipped logs is accurate" "$c2_pass" 65 "$c2_msg"

# Check 3 (15 pts): All original /home/access.log* files (plain and .gz) are preserved intact
c3_pass=true
missing_or_changed=""

verify_file() {
  _path="$1"
  _expected="$2"
  if [ ! -f "$_path" ]; then
    c3_pass=false
    missing_or_changed="${missing_or_changed} ${_path}(missing)"
  else
    _got=$(sha256sum "$_path" | awk '{print $1}')
    if [ "$_got" != "$_expected" ]; then
      c3_pass=false
      missing_or_changed="${missing_or_changed} ${_path}(modified)"
    fi
  fi
}

verify_file "/home/access.log" "6ceda4fe30de6a4b72097a7327367d41eadd1f23d16eb103444e9665a0637462"
verify_file "/home/access.log.1" "2013b5cbf84747e38a7e16c672f3e82bc7cf07bc069f409aba99530cf4ad61df"
verify_file "/home/access.log.2.gz" "bc91d4153eb3af6182a9d6e77d7f22d9b14db821eb39b530ff85a3a26862a740"
verify_file "/home/access.log.3.gz" "d4f4eb6289624b6f7431e637a1913bfc2f1d51f7f0266f1c475f2bf3b2777057"
verify_file "/home/access.log.4.gz" "514801b4f0507cc4d4ac35d50ab45a3970b1bc870abe2de1c7b04f8688661fcd"
verify_file "/home/access.log.5.gz" "7e74b0c644ae1c12ed5e843fb36d9a2dcceecbd77ad725c83d539cc5b7ab3dce"

if [ "$c3_pass" = "true" ]; then
  c3_msg="All 6 original /home/access.log* files (plain and gzipped) are intact."
else
  c3_msg="Original log files were altered or removed:${missing_or_changed}. Stream archives with zcat or gunzip -c instead of decompressing in place."
fi
add_check "All original /home/access.log* files are preserved intact" "$c3_pass" 15 "$c3_msg"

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
