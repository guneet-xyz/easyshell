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

expected_innocent=8
expected_cert="CASE-4471-CLOSED"

# Check 1 (20 pts): Daemon is reachable via GET /posts and GET /legal/clearance
c1_pass=false
c1_msg="Could not reach http://localhost:4000/posts or /legal/clearance."
posts_resp=$(curl -sf http://localhost:4000/posts 2>/dev/null || true)
clearance_resp=$(curl -sf http://localhost:4000/legal/clearance 2>/dev/null || true)
if [ -n "$posts_resp" ] && [ -n "$clearance_resp" ] && \
   printf '%s\n' "$posts_resp" | jq -e 'type == "array"' >/dev/null 2>&1 && \
   printf '%s\n' "$clearance_resp" | jq -e 'type == "object" and has("cleared")' >/dev/null 2>&1; then
  c1_pass=true
  c1_msg="Server at http://localhost:4000 is reachable."
fi
add_check "Server at http://localhost:4000 is reachable" "$c1_pass" 20 "$c1_msg"

# Check 2 (40 pts): Zero posts by exact author "Melon Usk" remain
c2_pass=false
c2_msg="Cannot check remaining Melon Usk posts until server is reachable."
if [ "$c1_pass" = "true" ]; then
  melon_left=$(printf '%s\n' "$posts_resp" | jq '[.[] | select(.author == "Melon Usk")] | length')
  if [ "$melon_left" -eq 0 ] 2>/dev/null; then
    c2_pass=true
    c2_msg="All posts by exact author \"Melon Usk\" have been deleted."
  else
    c2_msg="${melon_left} post(s) by exact author \"Melon Usk\" still remain on GET /posts."
  fi
fi
add_check "All posts by exact author \"Melon Usk\" are deleted" "$c2_pass" 40 "$c2_msg"

# Check 3 (25 pts): All 8 innocent posts remain untouched
c3_pass=false
c3_msg="Cannot check innocent posts until server is reachable."
if [ "$c1_pass" = "true" ]; then
  innocent_left=$(printf '%s\n' "$posts_resp" | jq '[.[] | select(.author != "Melon Usk")] | length')
  if [ "$innocent_left" -eq "$expected_innocent" ] 2>/dev/null; then
    c3_pass=true
    c3_msg="All ${expected_innocent} innocent posts (including lookalike authors and content mentions) remain intact."
  else
    deleted_innocent=$((expected_innocent - innocent_left))
    c3_msg="${deleted_innocent} innocent post(s) were deleted (match .author == \"Melon Usk\" strictly, case-sensitively)."
  fi
fi
add_check "All 8 innocent posts (including lookalikes) remain intact" "$c3_pass" 25 "$c3_msg"

# Check 4 (15 pts): GET /legal/clearance reports cleared: true with expected certificate
c4_pass=false
c4_msg="Cannot verify legal clearance until server is reachable."
if [ "$c1_pass" = "true" ]; then
  cleared=$(printf '%s\n' "$clearance_resp" | jq -r '.cleared')
  cert=$(printf '%s\n' "$clearance_resp" | jq -r '.certificate // ""')
  msg=$(printf '%s\n' "$clearance_resp" | jq -r '.message // ""')
  if [ "$cleared" = "true" ] && [ "$cert" = "$expected_cert" ]; then
    c4_pass=true
    c4_msg="Legal clearance granted (${cert})."
  else
    c4_msg="Legal clearance not granted: ${msg}"
  fi
fi
add_check "Legal clearance endpoint reports cleared: true" "$c4_pass" 15 "$c4_msg"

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
