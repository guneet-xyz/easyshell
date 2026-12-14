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

out_file="/home/deploy.out"
err_file="/home/deploy.err"
script="/home/deploy.sh"
checklist="/home/deploy-checklist.txt"

expected_out_hash="b09f60eaa528e02847e8af1f98019a18df50301f4d369ee8cb1921207e3f8c0c"
expected_err_hash="165f682d9f29b00ff64d826dac188b23b4e9bd632bda8ad75edf1f2a7b0b3530"
stale_out_hash="d629f4e08da98295bffa2f51dacd5755f926b08143b297d3c13a111e957c172b"
stale_err_hash="b1fba778cbe107cb977bc9c57573eea31a197927ee1c5bcc2e2284632e398912"
script_hash="519223803192c64c50ac7648e5e1a6ede9a5909ba722d41381a865124204f47d"
checklist_hash="07c5cd26205f9f87fb17852cdf99c4f90961103f454fd0ed89de1e13e4de0cab"

# Check 1 (20 pts): Both /home/deploy.out and /home/deploy.err exist and were updated
c1_pass=false
if [ ! -f "$out_file" ] || [ ! -f "$err_file" ]; then
  c1_msg="Both /home/deploy.out and /home/deploy.err must exist."
elif [ "$(hash_of "$out_file")" = "$stale_out_hash" ] && [ "$(hash_of "$err_file")" = "$stale_err_hash" ]; then
  c1_msg="/home/deploy.out and /home/deploy.err still contain the stale logs from the previous deploy."
else
  c1_pass=true
  c1_msg="Both /home/deploy.out and /home/deploy.err exist and have been updated."
fi
add_check "Both /home/deploy.out and /home/deploy.err exist and were updated" "$c1_pass" 20 "$c1_msg"

# Check 2 (35 pts): /home/deploy.out matches ./deploy.sh stdout byte-for-byte
c2_pass=false
c2_msg="File /home/deploy.out is missing."
if [ -f "$out_file" ]; then
  got_out=$(hash_of "$out_file")
  if [ "$got_out" = "$expected_out_hash" ]; then
    c2_pass=true
    c2_msg="/home/deploy.out matches ./deploy.sh standard output exactly."
  elif grep -q "Flawless victory" "$out_file" 2>/dev/null; then
    c2_msg="/home/deploy.out still contains stale lines from the previous deploy (use > instead of >> to overwrite)."
  elif grep -qE "warning:|error:" "$out_file" 2>/dev/null; then
    c2_msg="Standard error leaked into /home/deploy.out (redirect streams separately with > deploy.out 2> deploy.err, not 2>&1)."
  else
    c2_msg="/home/deploy.out does not match ./deploy.sh standard output."
  fi
fi
add_check "/home/deploy.out captures stdout cleanly (overwritten)" "$c2_pass" 35 "$c2_msg"

# Check 3 (30 pts): /home/deploy.err matches ./deploy.sh stderr byte-for-byte
c3_pass=false
c3_msg="File /home/deploy.err is missing."
if [ -f "$err_file" ]; then
  got_err=$(hash_of "$err_file")
  if [ "$got_err" = "$expected_err_hash" ]; then
    c3_pass=true
    c3_msg="/home/deploy.err matches ./deploy.sh standard error exactly."
  elif grep -q "everything is on fire" "$err_file" 2>/dev/null; then
    c3_msg="/home/deploy.err still contains stale errors from the previous deploy (use 2> instead of 2>> to overwrite)."
  elif grep -q "Pulling the latest changes" "$err_file" 2>/dev/null; then
    c3_msg="Standard output landed in /home/deploy.err (check that stdout goes to deploy.out and stderr goes to deploy.err)."
  else
    c3_msg="/home/deploy.err does not match ./deploy.sh standard error."
  fi
fi
add_check "/home/deploy.err captures stderr cleanly (overwritten)" "$c3_pass" 30 "$c3_msg"

# Check 4 (15 pts): /home/deploy.sh and /home/deploy-checklist.txt remain untouched
c4_pass=false
c4_msg="Existing file /home/deploy.sh or /home/deploy-checklist.txt was modified or removed."
if [ -f "$script" ] && [ "$(hash_of "$script")" = "$script_hash" ] && \
   [ -f "$checklist" ] && [ "$(hash_of "$checklist")" = "$checklist_hash" ]; then
  c4_pass=true
  c4_msg="/home/deploy.sh and /home/deploy-checklist.txt remain completely intact."
fi
add_check "/home/deploy.sh and /home/deploy-checklist.txt remain untouched" "$c4_pass" 15 "$c4_msg"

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
