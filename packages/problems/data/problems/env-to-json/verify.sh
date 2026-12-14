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

out="/home/config.json"
src="/home/.env"
expected_src_sha="47d770b73105ed8e6f55c9737ba0d5c1f826dd105bf8e7d75b32965915ebd53e"
expected_json=$(cat <<'EOF'
{"APP_NAME":"Chirp (staging)","APP_ENV":"production","PORT":"4000","HOST":"0.0.0.0","PUBLIC_URL":"https://chirp.dev/?ref=deploy&utm_source=env","LOG_LEVEL":"debug","DATABASE_URL":"postgres://melon:hunter2@db.internal:5432/chirp?sslmode=require&x=1","DB_POOL_MIN":"2","DB_POOL_MAX":"20","JWT_SECRET":"c2hlbGxiZWFyZCB3YXMgaGVyZQ==","API_SIGNING_KEY":"a=b=c==","CSRF_TOKEN":"Y2hpcnBjaGlycA=","BRAND_COLOR":"#1da1f2","GREETING":"Hello, world! # this is not a comment, it's part of the value","MOTTO":"\"move fast and break prod\"","NICKNAME":"'Kev'","INDENTED":"   three spaces, on purpose","EDIT_BUTTON_ENABLED":"false","DARK_MODE_ENABLED":"true","BLUE_CHECKMARK_PRICE":"8","SMTP_FROM":"Chirp <noreply@chirp.dev>","EMPTY":"","SENTRY_DSN":"","QUERY_STRING":"a=1&b=&c==","TRAILING_EQUALS":"wait=="}
EOF
)

# Check 1 (20 pts): Output file exists and is a valid JSON object
c1_pass=false
c1_msg="File /home/config.json does not exist."
if [ -f "$out" ]; then
  if jq -e 'type == "object"' "$out" >/dev/null 2>&1; then
    c1_pass=true
    c1_msg="/home/config.json exists and is a valid JSON object."
  elif jq -e . "$out" >/dev/null 2>&1; then
    c1_msg="/home/config.json is valid JSON, but it must be a single JSON object."
  else
    c1_msg="/home/config.json is not valid JSON (ensure quotes/special characters in values are properly JSON-escaped)."
  fi
fi
add_check "Output file /home/config.json exists and is a valid JSON object" "$c1_pass" 20 "$c1_msg"

# Check 2 (25 pts): Exact set of 25 keys present and all values are JSON strings
c2_pass=false
c2_msg="Cannot validate keys and value types until /home/config.json is a valid JSON object."
if [ "$c1_pass" = "true" ]; then
  if jq -e --argjson exp "$expected_json" 'keys == ($exp | keys) and all(.[]; type == "string")' "$out" >/dev/null 2>&1; then
    c2_pass=true
    c2_msg="All 25 uncommented keys from /home/.env are present and every value is a JSON string."
  elif jq -e 'any(.[]; type != "string")' "$out" >/dev/null 2>&1; then
    c2_msg="Found non-string JSON values; every .env value (including numbers and booleans) must remain a JSON string."
  else
    got_keys=$(jq -r 'length' "$out" 2>/dev/null || printf '0')
    c2_msg="Key set does not match /home/.env (got ${got_keys} key(s); expected 25 uncommented variables, skipping blank lines and # comments)."
  fi
fi
add_check "All 25 uncommented .env keys are present with string values" "$c2_pass" 25 "$c2_msg"

# Check 3 (40 pts): All values match verbatim semantically
c3_pass=false
c3_msg="Cannot verify values until /home/config.json is a valid JSON object."
if [ "$c1_pass" = "true" ]; then
  if jq -e --argjson exp "$expected_json" '. == $exp' "$out" >/dev/null 2>&1; then
    c3_pass=true
    c3_msg="All 25 configuration values match /home/.env verbatim (including =, #, quotes, spaces, and empty strings)."
  else
    c3_msg="One or more values do not match /home/.env verbatim (split on the FIRST '=' only; do not strip quotes, spaces, inline '#', or trailing '=')."
  fi
fi
add_check "All configuration values match /home/.env verbatim" "$c3_pass" 40 "$c3_msg"

# Check 4 (15 pts): Original /home/.env is intact
c4_pass=false
c4_msg="Original /home/.env is missing."
if [ -f "$src" ]; then
  got_sha=$(sha256sum "$src" | awk '{print $1}')
  if [ "$got_sha" = "$expected_src_sha" ]; then
    c4_pass=true
    c4_msg="Original /home/.env is intact."
  else
    c4_msg="Original /home/.env was modified; leave input fixtures untouched."
  fi
fi
add_check "Original /home/.env is preserved intact" "$c4_pass" 15 "$c4_msg"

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
