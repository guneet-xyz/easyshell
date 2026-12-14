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

# Check 1 (70 pts): /home/logs.txt has been removed
c1_pass=false
c1_msg="File /home/logs.txt still exists."
if [ ! -e /home/logs.txt ]; then
  c1_pass=true
  c1_msg="File /home/logs.txt has been permanently removed."
fi
add_check "File /home/logs.txt has been removed" "$c1_pass" 70 "$c1_msg"

# Check 2 (30 pts): All other files remain intact
c2_pass=false
bad=0
while IFS='|' read -r rel expected_hash; do
  [ -n "$rel" ] || continue
  target="/home/$rel"
  if [ ! -f "$target" ] || [ "$(hash_of "$target")" != "$expected_hash" ]; then
    bad=$((bad + 1))
  fi
done <<'EOF'
config.yaml|a0a7806ab67e9c1bf95291c4acb873008f70fd34f85fc08765dc0665a4ac66ba
logs-backup.txt|dacca873efe57ab2618649c6e1a7523b77e54c70fe3c5d0361fa9b1fa3ad2b83
readme.txt|9949d1227723e852e11282b1c11015511de34823d23bd9a3d0ec3e9410298bd8
EOF
if [ "$bad" -eq 0 ]; then
  c2_pass=true
  c2_msg="All sibling files (/home/readme.txt, /home/logs-backup.txt, /home/config.yaml) remain intact."
else
  c2_msg="${bad} sibling file(s) were accidentally removed or modified (avoid broad wildcards like logs*)."
fi
add_check "All other files in /home remain intact" "$c2_pass" 30 "$c2_msg"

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
