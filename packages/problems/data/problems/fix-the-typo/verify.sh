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

expected_content_json='"Dear boss,\nI wrote \"job\". I have always written \"job\" 😎\tSaved to C:\\Users\\me\\dreams"'
expected_token_sha="0315fc6cd1f8d1be6d72049c4285c8a657607e67f2d586477eeb9f5f4672e535"
expected_fix_sha="16910459d11c14b3d45fca110138abb2b09d9e33bd4c5a46e32209370b4dd253"

# Check 1 (20 pts): Daemon is reachable and post 1337 was edited via PUT (revision >= 2)
c1_pass=false
c1_msg="Could not reach http://localhost:4000/posts/1337."
post_resp=$(curl -sf http://localhost:4000/posts/1337 2>/dev/null || true)
if [ -n "$post_resp" ] && printf '%s\n' "$post_resp" | jq -e 'type == "object" and .id == 1337' >/dev/null 2>&1; then
  rev=$(printf '%s\n' "$post_resp" | jq -r '.revision // ""')
  edits=$(printf '%s' "$rev" | cut -d '-' -f 1)
  if [ "$edits" -ge 2 ] 2>/dev/null; then
    c1_pass=true
    c1_msg="Post 1337 was updated via PUT (revision=${rev})."
  else
    c1_msg="Post 1337 has not been updated yet (revision=${rev}; send an authenticated PUT to /posts/1337)."
  fi
fi
add_check "Post 1337 was updated via authenticated PUT" "$c1_pass" 20 "$c1_msg"

# Check 2 (50 pts): Post 1337 content matches fix.json exactly (including quotes, newline, tab, backslash, emoji)
c2_pass=false
c2_msg="Cannot verify post content until post 1337 has been updated."
if [ "$c1_pass" = "true" ]; then
  if printf '%s\n' "$post_resp" | jq -e --argjson exp "$expected_content_json" '.content == $exp' >/dev/null 2>&1; then
    c2_pass=true
    c2_msg="Post 1337 content matches /home/fix.json exactly (quotes, newline, tab, backslash, and emoji preserved)."
  else
    c2_msg="Post 1337 content does not match /home/fix.json exactly (let jq serialize JSON and pipe into curl -d @-)."
  fi
fi
add_check "Post 1337 content matches /home/fix.json exactly" "$c2_pass" 50 "$c2_msg"

# Check 3 (15 pts): Other posts (1336 and 1338) remain untouched on the server
c3_pass=false
c3_msg="Could not inspect other posts on http://localhost:4000/posts."
all_posts=$(curl -sf http://localhost:4000/posts 2>/dev/null || true)
if [ -n "$all_posts" ] && printf '%s\n' "$all_posts" | jq -e '
  (map(select(.id == 1336 and (.revision | startswith("7-")) and .content == "Twitter Clone is mine now. Kidding. Unless?")) | length == 1) and
  (map(select(.id == 1338 and (.revision | startswith("1-")) and .content == "So proud of my grandchild!!! Wizard!!!")) | length == 1)
' >/dev/null 2>&1; then
  c3_pass=true
  c3_msg="Other posts (1336 and 1338) remain untouched."
elif [ -n "$all_posts" ]; then
  c3_msg="Another post (1336 or 1338) was modified; only update post 1337."
fi
add_check "Other posts on the server remain untouched" "$c3_pass" 15 "$c3_msg"

# Check 4 (15 pts): Original /home/fix.json and /home/token.txt remain intact
c4_pass=false
c4_msg="Original /home/fix.json or /home/token.txt is missing."
if [ -f /home/fix.json ] && [ -f /home/token.txt ]; then
  got_fix_sha=$(sha256sum /home/fix.json | awk '{print $1}')
  got_tok_sha=$(sha256sum /home/token.txt | awk '{print $1}')
  if [ "$got_fix_sha" = "$expected_fix_sha" ] && [ "$got_tok_sha" = "$expected_token_sha" ]; then
    c4_pass=true
    c4_msg="Original /home/fix.json and /home/token.txt are intact."
  else
    c4_msg="Original /home/fix.json or /home/token.txt was modified; leave input fixtures untouched."
  fi
fi
add_check "Original /home/fix.json and /home/token.txt remain intact" "$c4_pass" 15 "$c4_msg"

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
