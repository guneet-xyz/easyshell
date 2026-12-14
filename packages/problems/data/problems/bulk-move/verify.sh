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

# Check 1 (15 pts): /home/logs directory exists
c1_pass=false
c1_msg="Directory /home/logs does not exist."
if [ -d /home/logs ]; then
  c1_pass=true
  c1_msg="Directory /home/logs exists."
elif [ -e /home/logs ]; then
  c1_msg="/home/logs exists but is not a directory."
fi
add_check "Directory /home/logs exists" "$c1_pass" 15 "$c1_msg"

# Check 2 (40 pts): All 10 .log files moved into /home/logs/ with intact contents and no extra files
c2_pass=false
c2_msg="Directory /home/logs is missing."
if [ "$c1_pass" = "true" ]; then
  missing=0
  corrupted=0
  while IFS='|' read -r name expected_hash; do
    [ -n "$name" ] || continue
    target="/home/logs/$name"
    if [ ! -f "$target" ]; then
      missing=$((missing + 1))
    elif [ "$(hash_of "$target")" != "$expected_hash" ]; then
      corrupted=$((corrupted + 1))
    fi
  done <<'EOF'
app.log|370f0090023faab32ac3b5c0d4f192913567d3b65571c6459153b67de7d3aae8
auth debug.log|ab00c84d69a3821365910bce339f94522bdc0c9264cca71d2c08373822b0c8d6
boot.log|15b2a3e06ddf13b4ef2ed8050cf995e9232618d58ba731a103d37d63bca93391
crash.log|b6092a57ecea20c8a094a36b4a91f9a32dc94fdef6a8e555a6620f824a4c1d65
debug.log|18e747dd4daf1cebe44d95274eb2410a24dbf8220cde849cad1951c989e0f47f
debug_backup.log|dc6563f478abc109c36d4c56cba045150539aa5213dbd1644b4bf4108639d003
error.log|cc69ae70840f82199d977fd4f0d54108c349fcdf7d97722857d7b908e2344211
kernel.log|e863fc1fabcdf671b116f089f035b6f8ce2520df2589725dfa701a39059948a9
output.log|8168c0a6efcf109c3739072d9aaad90820ed6a1ed5a5da2f9f33883b8814bdfc
session.log|136f73eeebd53d685296abcd3595ea19172c050e53c2a46ae4d9bbb45f646199
EOF
  logs_file_count=$(find /home/logs -type f 2>/dev/null | wc -l | tr -d ' ')
  logs_subdir_count=$(find /home/logs -mindepth 1 -type d 2>/dev/null | wc -l | tr -d ' ')
  if [ "$missing" -gt 0 ]; then
    c2_msg="${missing} of 10 .log files are missing from /home/logs/ (check nested folders and filenames with spaces)."
  elif [ "$corrupted" -gt 0 ]; then
    c2_msg="${corrupted} .log file(s) in /home/logs/ have altered contents."
  elif [ "$logs_file_count" -ne 10 ] || [ "$logs_subdir_count" -ne 0 ]; then
    c2_msg="/home/logs/ contains unexpected extra files or subdirectories."
  else
    c2_pass=true
    c2_msg="All 10 .log files are present directly inside /home/logs/ with exact original contents."
  fi
fi
add_check "All 10 .log files moved into /home/logs/ with intact contents" "$c2_pass" 40 "$c2_msg"

# Check 3 (25 pts): No .log files remain outside /home/logs/
c3_pass=false
stray=$(find /home -type f -name '*.log' ! -path '/home/logs/*' 2>/dev/null || true)
if [ -z "$stray" ]; then
  c3_pass=true
  c3_msg="No .log files remain outside /home/logs/."
else
  stray_count=$(printf '%s\n' "$stray" | wc -l | tr -d ' ')
  c3_msg="${stray_count} .log file(s) still exist outside /home/logs/ (make sure you moved rather than copied)."
fi
add_check "No .log files remain outside /home/logs/" "$c3_pass" 25 "$c3_msg"

# Check 4 (20 pts): All non-.log files remain intact in their original locations
c4_pass=false
bad_kept=0
while IFS='|' read -r rel expected_hash; do
  [ -n "$rel" ] || continue
  target="/home/$rel"
  if [ ! -f "$target" ] || [ "$(hash_of "$target")" != "$expected_hash" ]; then
    bad_kept=$((bad_kept + 1))
  fi
done <<'EOF'
notes.txt|12dad076939db66b8dd9c84e2f1735b4446c0d7901aed5926a4791580f604a46
report.pdf|f008fc957f8107fcad9e92fdbcde47ef6f5d7e151567c8873ae7ad6261777f01
backup/archive.zip|98bb7e9351470ede7c64a05c8688074d35aaba43f2a4cad3ec74fe1b70e09231
service/logger.txt|d7b4c5f9a5fa6237e813ed699fcce41c3b229e3f0314daee7e0564cde400d858
service/readme.txt|6a2e774939645ed249b50e30b4ada3bdaa56a7e20ba9728b672cb4e92481d4dd
system/config.yaml|502c66a73be5974215bc93e510008a83142124a1a6477c7674e84400b98e647e
user/data.csv|e0af2be21679d859fa60c48fb33da4de8f26582b08fddc711059172ef378af37
user/notes.md|37c5300dffc9b8f25d503c5da0dcf390f93a20a189b3edd9ed54bd67ca63c925
EOF
if [ "$bad_kept" -eq 0 ]; then
  c4_pass=true
  c4_msg="All 8 non-.log files remain intact in their original locations."
else
  c4_msg="${bad_kept} non-.log file(s) were moved, deleted, or modified."
fi
add_check "All non-.log files remain untouched in their original locations" "$c4_pass" 20 "$c4_msg"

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
