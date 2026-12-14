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

hash_of() {
  sha256sum "$1" 2>/dev/null | awk '{print $1}'
}

out="/home/exit-codes.txt"
expected_hash="a4fffb3f4f2baedf44c88107f06654c3bccf376754c8c8214832d1234674bfa9"

# Check 1 (20 pts): /home/exit-codes.txt exists and has exactly 5 lines
c1_pass=false
c1_msg="File /home/exit-codes.txt does not exist."
if [ -f "$out" ]; then
  lines=$(wc -l < "$out" | tr -d ' ')
  if [ "$lines" -eq 5 ]; then
    c1_pass=true
    c1_msg="/home/exit-codes.txt exists and has 5 check lines."
  else
    c1_msg="/home/exit-codes.txt has ${lines} line(s); expected 5 (silence each check script with >/dev/null 2>&1 so its output doesn't leak into the report)."
  fi
fi
add_check "/home/exit-codes.txt exists with 5 lines" "$c1_pass" 20 "$c1_msg"

# Check 2 (30 pts): All 5 exact exit codes (0, 1, 0, 2, 42) are captured accurately
c2_pass=false
c2_msg="Create /home/exit-codes.txt first."
if [ -f "$out" ] && [ -s "$out" ]; then
  got_codes=$(awk '{print $1 ":" $2}' "$out" 2>/dev/null | tr '\n' ' ')
  exp_codes="01-lint.sh:0 02-unit-tests.sh:1 03-security-scan.sh:0 04-build.sh:2 05-smoke-test.sh:42 "
  if [ "$got_codes" = "$exp_codes" ]; then
    c2_pass=true
    c2_msg="All 5 script names and exact exit codes (0, 1, 0, 2, 42) are recorded accurately."
  elif grep -q "02-unit-tests.sh 0" "$out" 2>/dev/null; then
    c2_msg="Exit codes were recorded as 0! Capture code=\$? IMMEDIATELY after running the script, before calling basename or any other command."
  else
    c2_msg="Script names or exit codes in /home/exit-codes.txt do not match expected values (0, 1, 0, 2, 42)."
  fi
fi
add_check "All 5 scripts' exact exit codes captured via \$?" "$c2_pass" 30 "$c2_msg"

# Check 3 (35 pts): Exact PASS/FAIL classification and byte-for-byte match
c3_pass=false
c3_msg="Create /home/exit-codes.txt first."
if [ -f "$out" ] && [ -s "$out" ]; then
  if [ "$(hash_of "$out")" = "$expected_hash" ]; then
    c3_pass=true
    c3_msg="/home/exit-codes.txt matches expected '<script> <code> <PASS|FAIL>' report byte-for-byte."
  elif grep -qE '04-build\.sh 2 PASS|05-smoke-test\.sh 42 PASS' "$out" 2>/dev/null; then
    c3_msg="Non-zero exit codes 2 and 42 must be marked FAIL, not PASS (check [ \"\$code\" -eq 0 ], not [ \"\$code\" -eq 1 ])."
  else
    c3_msg="/home/exit-codes.txt format does not match '<basename> <code> <PASS|FAIL>' byte-for-byte."
  fi
fi
add_check "PASS/FAIL classification matches byte-for-byte" "$c3_pass" 35 "$c3_msg"

# Check 4 (15 pts): All 5 check scripts in /home/checks/ remain untouched
c4_pass=false
chk_bad=0
while IFS='|' read -r rel exp; do
  [ -n "$rel" ] || continue
  if [ ! -f "/home/checks/$rel" ] || [ "$(hash_of "/home/checks/$rel")" != "$exp" ]; then
    chk_bad=$((chk_bad + 1))
  fi
done <<'EOF'
01-lint.sh|d08a30d70955ca99f40f18e7a5f4c574326621f39c5ac9d5af4e76918e36134d
02-unit-tests.sh|ab90dc912d4030feb68338b4f5f9e1ba2b9e1bf9a262bbe09fd349aaa5e40182
03-security-scan.sh|acff1dd4c9da1442283d7a12073881ad0060662e309409ad4b6a06b419c00685
04-build.sh|15086398a7e000d9722fcfe8f3e967956fbdb40d27c1db3a8b1a75adf40d753f
05-smoke-test.sh|ce66b8f1a04ff0da40b5ee845a5522bf360b291d01c06175edc0e3315d21cbc3
EOF
if [ "$chk_bad" -eq 0 ]; then
  c4_pass=true
  c4_msg="All 5 CI scripts in /home/checks/ remain completely intact."
else
  c4_msg="${chk_bad} script(s) in /home/checks/ were modified or removed."
fi
add_check "All 5 scripts in /home/checks/ remain untouched" "$c4_pass" 15 "$c4_msg"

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
