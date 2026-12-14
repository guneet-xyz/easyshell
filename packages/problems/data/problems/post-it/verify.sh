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

expected_content="Easyshell is a great platform"
expected_author="Alice"

# Check 1 (20 pts): Daemon at http://localhost:4000 is reachable and returns valid JSON
c1_pass=false
c1_msg="Could not reach http://localhost:4000/most-recent-post."
resp=$(curl -sf http://localhost:4000/most-recent-post 2>/dev/null || true)
if [ -n "$resp" ] && printf '%s\n' "$resp" | jq -e 'type == "object" and has("id")' >/dev/null 2>&1; then
  c1_pass=true
  c1_msg="Server at http://localhost:4000 is reachable and returned the most recent post."
fi
add_check "Server at http://localhost:4000 is reachable" "$c1_pass" 20 "$c1_msg"

# Check 2 (30 pts): A new post was created via POST /new-post (id >= 101)
c2_pass=false
c2_msg="Cannot verify created post until server is reachable."
if [ "$c1_pass" = "true" ]; then
  post_id=$(printf '%s\n' "$resp" | jq -r '.id // 0')
  if [ "$post_id" -ge 101 ] 2>/dev/null; then
    c2_pass=true
    c2_msg="New post created on the server (post_id=${post_id})."
  else
    c2_msg="No new post found on the server (latest post is still initial id=${post_id}; send a POST request to /new-post)."
  fi
fi
add_check "A new post was created via POST /new-post" "$c2_pass" 30 "$c2_msg"

# Check 3 (25 pts): Most recent post has the required content
c3_pass=false
c3_msg="Cannot verify post content until a new post is created."
if [ "$c2_pass" = "true" ]; then
  got_content=$(printf '%s\n' "$resp" | jq -r '.content // ""')
  if [ "$got_content" = "$expected_content" ]; then
    c3_pass=true
    c3_msg="Post content matches \"${expected_content}\"."
  else
    c3_msg="Expected post content \"${expected_content}\", got \"${got_content}\"."
  fi
fi
add_check "Most recent post content matches required text" "$c3_pass" 25 "$c3_msg"

# Check 4 (25 pts): Most recent post has the required author
c4_pass=false
c4_msg="Cannot verify post author until a new post is created."
if [ "$c2_pass" = "true" ]; then
  got_author=$(printf '%s\n' "$resp" | jq -r '.author // ""')
  if [ "$got_author" = "$expected_author" ]; then
    c4_pass=true
    c4_msg="Post author matches \"${expected_author}\"."
  else
    c4_msg="Expected post author \"${expected_author}\", got \"${got_author}\"."
  fi
fi
add_check "Most recent post author matches \"Alice\"" "$c4_pass" 25 "$c4_msg"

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
