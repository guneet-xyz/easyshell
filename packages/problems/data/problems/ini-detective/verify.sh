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

out="/home/db-port.txt"
src="/home/config.ini"
expected_src_sha="1b6e01cd4d4793dbef38e95250e567c5edbe2df29d6aab1b535b916dbbb68dda"
expected_port="25432"

# Check 1 (20 pts): Output file exists and contains a single port number
c1_pass=false
c1_msg="File /home/db-port.txt does not exist."
val=""
if [ -f "$out" ]; then
  trimmed=$(tr -d ' \t\r' < "$out" | sed '/^$/d')
  line_count=$(printf '%s\n' "$trimmed" | sed '/^$/d' | wc -l | tr -d ' ')
  if [ -z "$trimmed" ]; then
    c1_msg="/home/db-port.txt exists but is empty."
  elif [ "$line_count" -ne 1 ]; then
    c1_msg="/home/db-port.txt must contain a single port number on one line (found ${line_count} lines)."
  elif printf '%s\n' "$trimmed" | grep -Eq '^[0-9]+$'; then
    val="$trimmed"
    c1_pass=true
    c1_msg="/home/db-port.txt exists and contains a single port number (${val})."
  else
    c1_msg="/home/db-port.txt must contain only the numeric port value (got: ${trimmed})."
  fi
fi
add_check "Output file /home/db-port.txt exists and contains a single port number" "$c1_pass" 20 "$c1_msg"

# Check 2 (65 pts): Extracted port matches [database] port = 25432
c2_pass=false
c2_msg="Cannot verify database port until /home/db-port.txt contains a single port number."
if [ "$c1_pass" = "true" ]; then
  if [ "$val" = "$expected_port" ]; then
    c2_pass=true
    c2_msg="Extracted the exact [database] port (${expected_port})."
  else
    c2_msg="Expected port ${expected_port} from the exact [database] section, got ${val} (ignore other sections like [database_replica], comments starting with ';', and lookalike keys like port_admin)."
  fi
fi
add_check "Extracted port matches exact [database] port (25432)" "$c2_pass" 65 "$c2_msg"

# Check 3 (15 pts): Original /home/config.ini is intact
c3_pass=false
c3_msg="Original /home/config.ini is missing."
if [ -f "$src" ]; then
  got_sha=$(sha256sum "$src" | awk '{print $1}')
  if [ "$got_sha" = "$expected_src_sha" ]; then
    c3_pass=true
    c3_msg="Original /home/config.ini is intact."
  else
    c3_msg="Original /home/config.ini was modified; leave input fixtures untouched."
  fi
fi
add_check "Original /home/config.ini is preserved intact" "$c3_pass" 15 "$c3_msg"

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
