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

out="/home/secrets.txt"
src="/home/vault.txt"
expected_src_sha="7d91e7f9aa847957617ad7e53be392d47e46ed5bff24d0701bb5553a409cdf6a"
expected_out_sha="85c167df68f32d6e406f083a41abecad571d57268b5a2e3bc57eefba0dc5cd71"

# Check 1 (15 pts): Output file exists and is non-empty
c1_pass=false
c1_msg="File /home/secrets.txt does not exist."
if [ -f "$out" ]; then
  if [ -s "$out" ]; then
    c1_pass=true
    c1_msg="/home/secrets.txt exists and is non-empty."
  else
    c1_msg="/home/secrets.txt exists but is empty."
  fi
fi
add_check "Output file /home/secrets.txt exists and is non-empty" "$c1_pass" 15 "$c1_msg"

# Check 2 (20 pts): Marker lines are excluded from /home/secrets.txt
c2_pass=false
c2_msg="Cannot check marker lines until /home/secrets.txt is non-empty."
if [ "$c1_pass" = "true" ]; then
  if grep -Eq '^-----(BEGIN|END) SECRET-----$' "$out"; then
    c2_msg="/home/secrets.txt still includes '-----BEGIN SECRET-----' or '-----END SECRET-----' marker lines."
  else
    c2_pass=true
    c2_msg="No BEGIN/END marker lines remain in /home/secrets.txt."
  fi
fi
add_check "BEGIN/END marker lines are stripped from /home/secrets.txt" "$c2_pass" 20 "$c2_msg"

# Check 3 (50 pts): Exact secret contents match (preserving blank lines and dashes inside blocks, ignoring decoys)
c3_pass=false
c3_msg="Cannot verify extracted secrets until /home/secrets.txt is non-empty."
if [ "$c1_pass" = "true" ]; then
  got_out_sha=$(sha256sum "$out" | awk '{print $1}')
  if [ "$got_out_sha" = "$expected_out_sha" ]; then
    c3_pass=true
    c3_msg="All 13 secret lines (including internal blank line and dashes) match exactly with zero decoy leakage."
  else
    got_lines=$(wc -l < "$out" | tr -d ' ')
    if [ "$got_lines" -gt 13 ]; then
      c3_msg="Expected 13 secret lines, found ${got_lines} (anchor marker matches to exact whole lines so decoy disclaimers mentioning BEGIN/END are ignored)."
    elif [ "$got_lines" -lt 13 ]; then
      c3_msg="Expected 13 secret lines, found ${got_lines} (do not strip blank lines or lines containing '-----' inside secret blocks)."
    else
      c3_msg="Extracted lines in /home/secrets.txt do not match the exact contents of the secret blocks in /home/vault.txt."
    fi
  fi
fi
add_check "Extracted secret lines match exact expected block contents" "$c3_pass" 50 "$c3_msg"

# Check 4 (15 pts): Original /home/vault.txt is intact
c4_pass=false
c4_msg="Original /home/vault.txt is missing."
if [ -f "$src" ]; then
  got_sha=$(sha256sum "$src" | awk '{print $1}')
  if [ "$got_sha" = "$expected_src_sha" ]; then
    c4_pass=true
    c4_msg="Original /home/vault.txt is intact."
  else
    c4_msg="Original /home/vault.txt was modified; leave input fixtures untouched."
  fi
fi
add_check "Original /home/vault.txt is preserved intact" "$c4_pass" 15 "$c4_msg"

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
