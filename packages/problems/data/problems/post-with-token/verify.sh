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

token="pWCB9FtISBilgXOPyWdEcSXLHAEjwebPbDTdF12vDuUKeDTM"
expected_content="Easyshell is a great platform"
token_file="/home/token.txt"
expected_token_sha="180aa0de1fed4d697a31504a6798c2d41ed09956cc423f8a2da68f4c05e16817"

# Check 1 (20 pts): Daemon is reachable via authenticated GET /most-recent-post
c1_pass=false
c1_msg="Could not reach http://localhost:4000/most-recent-post."
resp=$(curl -sf -H "Authorization: Bearer ${token}" http://localhost:4000/most-recent-post 2>/dev/null || true)
if [ -n "$resp" ] && printf '%s\n' "$resp" | jq -e 'type == "object" and has("id")' >/dev/null 2>&1; then
  c1_pass=true
  c1_msg="Server at http://localhost:4000 is reachable."
fi
add_check "Server at http://localhost:4000 is reachable" "$c1_pass" 20 "$c1_msg"

# Check 2 (35 pts): A new authenticated post was created (id >= 1235, author == easyshell-user)
c2_pass=false
c2_msg="Cannot verify created post until server is reachable."
if [ "$c1_pass" = "true" ]; then
  post_id=$(printf '%s\n' "$resp" | jq -r '.id // 0')
  post_author=$(printf '%s\n' "$resp" | jq -r '.author // ""')
  if [ "$post_id" -ge 1235 ] 2>/dev/null && [ "$post_author" = "easyshell-user" ]; then
    c2_pass=true
    c2_msg="Authenticated post created on the server (post_id=${post_id}, author=${post_author})."
  else
    c2_msg="No new authenticated post found on the server (latest id=${post_id}; send POST /new-post with Authorization: Bearer <token>)."
  fi
fi
add_check "New authenticated post created via POST /new-post" "$c2_pass" 35 "$c2_msg"

# Check 3 (30 pts): Most recent post has the required content
c3_pass=false
c3_msg="Cannot verify post content until a new authenticated post is created."
if [ "$c2_pass" = "true" ]; then
  got_content=$(printf '%s\n' "$resp" | jq -r '.content // ""')
  if [ "$got_content" = "$expected_content" ]; then
    c3_pass=true
    c3_msg="Post content matches \"${expected_content}\"."
  else
    c3_msg="Expected post content \"${expected_content}\", got \"${got_content}\"."
  fi
fi
add_check "Most recent post content matches required text" "$c3_pass" 30 "$c3_msg"

# Check 4 (15 pts): Original /home/token.txt is preserved intact
c4_pass=false
c4_msg="Original /home/token.txt is missing."
if [ -f "$token_file" ]; then
  got_sha=$(sha256sum "$token_file" | awk '{print $1}')
  if [ "$got_sha" = "$expected_token_sha" ]; then
    c4_pass=true
    c4_msg="Original /home/token.txt is intact."
  else
    c4_msg="Original /home/token.txt was modified; leave input fixtures untouched."
  fi
fi
add_check "Original /home/token.txt is preserved intact" "$c4_pass" 15 "$c4_msg"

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
