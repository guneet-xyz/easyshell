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

out="/home/post.txt"

# Check 1 (20 pts): /home/post.txt exists and is non-empty
c1_pass=false
c1_msg="File /home/post.txt does not exist."
if [ -f "$out" ]; then
  if [ -s "$out" ]; then
    c1_pass=true
    c1_msg="/home/post.txt exists and is non-empty."
  else
    c1_msg="/home/post.txt exists but is empty."
  fi
fi
add_check "Output file /home/post.txt exists and is non-empty" "$c1_pass" 20 "$c1_msg"

# Check 2 (20 pts): /home/post.txt contains raw text (not raw JSON or JSON-quoted string)
c2_pass=false
c2_msg="Cannot check format until /home/post.txt exists and is non-empty."
if [ "$c1_pass" = "true" ]; then
  first_char=$(head -c 1 "$out")
  if [ "$first_char" = "{" ]; then
    c2_msg="/home/post.txt contains a JSON object instead of just the post content (extract .content with jq -r)."
  elif [ "$first_char" = '"' ]; then
    c2_msg="/home/post.txt is wrapped in JSON quotes (use jq -r .content to strip quotes and decode newlines)."
  else
    c2_pass=true
    c2_msg="/home/post.txt contains unquoted plain text."
  fi
fi
add_check "Output /home/post.txt is plain text (not JSON or quoted)" "$c2_pass" 20 "$c2_msg"

# Check 3 (60 pts): Content matches live GET /most-recent-post .content exactly
c3_pass=false
c3_msg="Cannot verify content until /home/post.txt contains plain text."
if [ "$c2_pass" = "true" ]; then
  expected_content=$(curl -sf http://localhost:4000/most-recent-post 2>/dev/null | jq -r '.content // ""' 2>/dev/null || true)
  actual_content=$(cat "$out")
  if [ -n "$expected_content" ] && [ "$actual_content" = "$expected_content" ]; then
    c3_pass=true
    c3_msg="Content in /home/post.txt matches the most recent post from http://localhost:4000/most-recent-post exactly."
  elif [ -z "$expected_content" ]; then
    c3_msg="Could not reach http://localhost:4000/most-recent-post to verify content."
  else
    c3_msg="/home/post.txt does not match the exact content field returned by http://localhost:4000/most-recent-post."
  fi
fi
add_check "Content matches GET /most-recent-post exactly" "$c3_pass" 60 "$c3_msg"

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
