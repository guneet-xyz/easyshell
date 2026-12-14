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

index_hash="626aecaec995eec74299ab03a658051d677b6e504516f7aa5dab92beb841bf79"
about_hash="169a6eaf29bc2d1808370017f943d79097dbb9975397c0c676f76aa50b65d5b3"
styles_hash="2962b955b6555f16d7c88fb953cd750aa33acd50d57e528478970e3b531ad0cb"

# Check 1 (45 pts): /home/index.html exists with exact original content
c1_pass=false
c1_msg="File /home/index.html does not exist."
if [ -f /home/index.html ]; then
  if [ "$(hash_of /home/index.html)" = "$index_hash" ]; then
    c1_pass=true
    c1_msg="/home/index.html exists with the exact original contents of index.htlm."
  else
    c1_msg="/home/index.html exists, but its contents do not match the original index.htlm."
  fi
fi
add_check "File /home/index.html exists with exact original contents" "$c1_pass" 45 "$c1_msg"

# Check 2 (35 pts): Old mistyped /home/index.htlm no longer exists
c2_pass=false
c2_msg="Old file /home/index.htlm still exists (use mv to rename, not cp)."
if [ ! -e /home/index.htlm ]; then
  c2_pass=true
  c2_msg="Mistyped file /home/index.htlm has been removed."
fi
add_check "Mistyped file /home/index.htlm no longer exists" "$c2_pass" 35 "$c2_msg"

# Check 3 (20 pts): Sibling files remain untouched
c3_pass=false
c3_msg="One or more sibling files (/home/about.html, /home/styles.css) were modified or removed."
if [ -f /home/about.html ] && [ "$(hash_of /home/about.html)" = "$about_hash" ] &&
   [ -f /home/styles.css ] && [ "$(hash_of /home/styles.css)" = "$styles_hash" ]; then
  c3_pass=true
  c3_msg="Sibling files (/home/about.html and /home/styles.css) remain untouched."
fi
add_check "Sibling files remain untouched" "$c3_pass" 20 "$c3_msg"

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
