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

out="/home/version.txt"
src="/home/parrot party/src/__about__.py"
expected_src_sha="5dfcd52a7ad6560f09b46dd1796456f2d18a6eb3053fff67e68928d1708b0021"
expected_ver="10.2.7-rc.1+build.42"

# Check 1 (25 pts): /home/version.txt exists and contains a single non-empty line
c1_pass=false
c1_msg="File /home/version.txt does not exist."
val=""
if [ -f "$out" ]; then
  cleaned=$(tr -d '\r' < "$out" | sed '/^[[:space:]]*$/d')
  line_count=$(printf '%s\n' "$cleaned" | sed '/^$/d' | wc -l | tr -d ' ')
  if [ -z "$cleaned" ]; then
    c1_msg="/home/version.txt exists but is empty."
  elif [ "$line_count" -ne 1 ]; then
    c1_msg="/home/version.txt must contain only the final assigned version on a single line (found ${line_count} lines; did you forget tail -n 1?)."
  else
    val="$cleaned"
    c1_pass=true
    c1_msg="/home/version.txt exists and contains a single line."
  fi
fi
add_check "Output /home/version.txt exists with a single line" "$c1_pass" 25 "$c1_msg"

# Check 2 (60 pts): Version equals final real assignment 10.2.7-rc.1+build.42
c2_pass=false
c2_msg="Cannot verify version string until /home/version.txt contains a single non-empty line."
if [ "$c1_pass" = "true" ]; then
  if [ "$val" = "$expected_ver" ]; then
    c2_pass=true
    c2_msg="Extracted final version matches ${expected_ver} exactly."
  elif [ "$val" = "99.9.9" ] || [ "$val" = "1.0.0" ] || [ "$val" = "0.1.0" ]; then
    c2_msg="Got commented decoy version (${val}); ignore lines that start with #."
  elif [ "$val" = "1.0.3" ] || [ "$val" = "1.0.4" ]; then
    c2_msg="Got string-literal decoy (${val}); anchor your regex so only whitespace may precede __version__."
  elif [ "$val" = "0.13.20" ] || [ "$val" = "1.2.0" ]; then
    c2_msg="Got an earlier assignment (${val}); extract the last real assignment (including indented blocks)."
  elif [ "$val" = "10.2.7" ]; then
    c2_msg="Truncated version (${val}); extract the full string inside quotes including pre-release and build metadata."
  else
    c2_msg="Expected ${expected_ver}, got: ${val}."
  fi
fi
add_check "Extracted final assigned version matches ${expected_ver}" "$c2_pass" 60 "$c2_msg"

# Check 3 (15 pts): Original __about__.py is preserved intact
c3_pass=false
c3_msg="Original __about__.py is missing."
if [ -f "$src" ]; then
  got_src_sha=$(sha256sum "$src" | awk '{print $1}')
  if [ "$got_src_sha" = "$expected_src_sha" ]; then
    c3_pass=true
    c3_msg="Original __about__.py is intact."
  else
    c3_msg="Original __about__.py was modified; leave input fixtures untouched."
  fi
fi
add_check "Original __about__.py is preserved intact" "$c3_pass" 15 "$c3_msg"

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
