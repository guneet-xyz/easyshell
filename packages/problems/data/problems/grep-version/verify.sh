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
expected_src_sha="3ddd9b427bb2500e2f1ce8a24aa42cde11714db956c9b74d96618945ff383293"
expected_ver="10.13.20"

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
    c1_msg="/home/version.txt must contain a single line with only the version (found ${line_count} lines)."
  else
    val="$cleaned"
    c1_pass=true
    c1_msg="/home/version.txt exists and contains a single line."
  fi
fi
add_check "Output /home/version.txt exists with a single line" "$c1_pass" 25 "$c1_msg"

# Check 2 (60 pts): Version equals 10.13.20 exactly (no quotes, no variable name)
c2_pass=false
c2_msg="Cannot verify version string until /home/version.txt has a single non-empty line."
if [ "$c1_pass" = "true" ]; then
  if [ "$val" = "$expected_ver" ]; then
    c2_pass=true
    c2_msg="Extracted version matches ${expected_ver} exactly."
  elif printf '%s' "$val" | grep -q '__version__'; then
    c2_msg="Expected only the version string (no __version__ = prefix); use grep -o."
  elif printf '%s' "$val" | grep -q '["'\'']'; then
    c2_msg="Expected only the version string without surrounding quotes (got: ${val})."
  else
    c2_msg="Expected version ${expected_ver}, got: ${val} (make sure your regex matches multi-digit X.Y.Z segments and quotes the spaced file path)."
  fi
fi
add_check "Extracted version matches ${expected_ver} exactly" "$c2_pass" 60 "$c2_msg"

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
