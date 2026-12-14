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

# Check 1 (60 pts): /home/logs directory and all its contents are completely gone
c1_pass=false
c1_msg="Directory /home/logs still exists."
if [ ! -e /home/logs ]; then
  c1_pass=true
  c1_msg="Directory /home/logs and all its contents have been completely removed."
elif [ -d /home/logs ]; then
  remaining=$(find /home/logs -mindepth 1 2>/dev/null | wc -l | tr -d ' ')
  if [ "$remaining" -eq 0 ]; then
    c1_msg="/home/logs is empty, but the directory itself still exists (remove the folder itself with rm -r logs)."
  else
    c1_msg="/home/logs still exists with ${remaining} item(s) inside (including hidden files or subdirectories)."
  fi
fi
add_check "Directory /home/logs completely removed" "$c1_pass" 60 "$c1_msg"

# Check 2 (20 pts): Sibling top-level files remain intact
c2_pass=false
bad_top=0
while IFS='|' read -r rel expected_hash; do
  [ -n "$rel" ] || continue
  target="/home/$rel"
  if [ ! -f "$target" ] || [ "$(hash_of "$target")" != "$expected_hash" ]; then
    bad_top=$((bad_top + 1))
  fi
done <<'EOF'
README.md|cc240b5ff56b2cfa934c384277a1a1d5acc674c64fafaebac358d00876e3938b
data.csv|d768153e78174931a5d4aa34eeb13cd8af4834c93dd52c4fb6029cd8f2a30b35
report.txt|7963fca1db03d266a23e07389d2e5c14daf332b960300f39db337b8fbbd53a78
script.sh|4cd170152c4cdc851a8d365a7ce19868dff1006779c2186108e6b7ae0253d8b4
EOF
if [ "$bad_top" -eq 0 ]; then
  c2_pass=true
  c2_msg="All top-level sibling files remain intact."
else
  c2_msg="${bad_top} top-level sibling file(s) were removed or modified."
fi
add_check "Top-level sibling files remain intact" "$c2_pass" 20 "$c2_msg"

# Check 3 (20 pts): Sibling directories (/home/system and /home/user) remain intact
c3_pass=false
bad_dirs=0
while IFS='|' read -r rel expected_hash; do
  [ -n "$rel" ] || continue
  target="/home/$rel"
  if [ ! -f "$target" ] || [ "$(hash_of "$target")" != "$expected_hash" ]; then
    bad_dirs=$((bad_dirs + 1))
  fi
done <<'EOF'
system/boot.log|31e032e441c13f51d651d65619bc6ef4b87c05502c98fa42bf985b6a63f3872a
system/config.yaml|9cf3a5f89adc05f90e87b284d40f8e39e1b763d9f9df307327e6f127ed492175
system/kernel.log|27828b83066e7aaf107fa018f8716a3361ebddafe81f056d799b70ece2ee1b83
user/preferences.json|285b3abf51145af18a6c44f634e320f129057ca1e4a5a573d69e3e13efc8438e
user/session.log|d51941e762bd139a3e17b746c5075ff0f44689d4b91cc00197d05f6f44707ba6
EOF
if [ "$bad_dirs" -eq 0 ]; then
  c3_pass=true
  c3_msg="Sibling directories /home/system/ and /home/user/ (including their .log files) remain intact."
else
  c3_msg="${bad_dirs} file(s) inside /home/system/ or /home/user/ were removed or modified."
fi
add_check "Sibling directories /home/system/ and /home/user/ remain intact" "$c3_pass" 20 "$c3_msg"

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
