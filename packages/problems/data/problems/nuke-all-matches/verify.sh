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

# Check 1 (60 pts): No .log files remain anywhere under /home
c1_pass=false
remaining_logs=$(find /home -type f -name '*.log' 2>/dev/null || true)
if [ -z "$remaining_logs" ]; then
  c1_pass=true
  c1_msg="All .log files (including nested, hidden, and spaced filenames) have been removed."
else
  rem_count=$(printf '%s\n' "$remaining_logs" | wc -l | tr -d ' ')
  c1_msg="${rem_count} .log file(s) still remain under /home (check deep folders, hidden files, and filenames with spaces)."
fi
add_check "No .log files remain anywhere under /home" "$c1_pass" 60 "$c1_msg"

# Check 2 (20 pts): Non-.log files inside /home/logs/ remain intact
c2_pass=false
bad_in_logs=0
while IFS='|' read -r rel expected_hash; do
  [ -n "$rel" ] || continue
  target="/home/$rel"
  if [ ! -f "$target" ] || [ "$(hash_of "$target")" != "$expected_hash" ]; then
    bad_in_logs=$((bad_in_logs + 1))
  fi
done <<'EOF'
logs/archive.zip|919b0c86711b9db52ed0af534115036eae3d5c52f9b33c4a9ff71c52055df1be
logs/debug.txt|a74a1dbc77245e323dcbc4d54d31a5cd634b28b074549ce73f6d1558e5f48a66
logs/log-config.yaml|fee4a23a4dca64618d2902a17308ce65615b27d066b9e4420b13f913bdbe6d30
logs/notes.txt|70070178a1c05f66fcd54d32d25b72446addddb88156fc65f5a3c96d40c7b94b
logs/old_data.json|e1e8315dcdc2e93fd74b3083d7ea3d848fe019aad66975243cb180c1d38b5f7f
EOF
if [ "$bad_in_logs" -eq 0 ]; then
  c2_pass=true
  c2_msg="All 5 non-.log files inside /home/logs/ remain intact."
else
  c2_msg="${bad_in_logs} non-.log file(s) inside /home/logs/ were deleted or modified (do not delete the logs/ folder itself!)."
fi
add_check "Non-.log files inside /home/logs/ remain intact" "$c2_pass" 20 "$c2_msg"

# Check 3 (20 pts): Non-.log files outside /home/logs/ remain intact
c3_pass=false
bad_other=0
while IFS='|' read -r rel expected_hash; do
  [ -n "$rel" ] || continue
  target="/home/$rel"
  if [ ! -f "$target" ] || [ "$(hash_of "$target")" != "$expected_hash" ]; then
    bad_other=$((bad_other + 1))
  fi
done <<'EOF'
README.md|a9134816511043fbf6b049e25aaba2e343e007f6c3281276a0ac2917a7f7e3b4
data.csv|3078305d75f5f2ea1004cd8ac4e805b5cad1e00f902a7f828a9108d518dc3b18
report.txt|a01192bb8ccb07900936065f72dd78a487365060f8d3fcfbac582d4afd20bc49
script.sh|b4d644d4279594903f1a9911956432d9473041f2984fc6014c14d7402c7d126c
system/config.yaml|4bf4273568ac413e0cac73e1aff404dc8ac1dd75daf028e7b8dd153a916f5d2f
user/preferences.json|711faa113e1141f30416d2786718fbc878548570b7a18181360a356e2326e14f
EOF
if [ "$bad_other" -eq 0 ]; then
  c3_pass=true
  c3_msg="All 6 other non-.log files across /home, /home/system/, and /home/user/ remain intact."
else
  c3_msg="${bad_other} non-.log file(s) in /home, /home/system/, or /home/user/ were deleted or modified."
fi
add_check "All other non-.log files remain intact" "$c3_pass" 20 "$c3_msg"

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
