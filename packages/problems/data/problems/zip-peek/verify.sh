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

out="/home/contents.txt"
expected=$(cat <<'EOF'
.passwords.txt
README.txt
Vacation Photos/IMG 0042.txt
Vacation Photos/beach day.txt
Zzz.txt
apple.txt
db-dump-2026-11-13.sql
dump/.gitkeep
dump/old/orders-2019.sql
dump/orders.sql
dump/users.sql
minecraft/server.properties
minecraft/world/level.dat
schema.sql
todo list.txt
EOF
)

# Check 1 (20 pts): /home/contents.txt exists and is non-empty
c1_pass=false
c1_msg="File /home/contents.txt does not exist."
raw_lines=""
if [ -f "$out" ]; then
  raw_lines=$(sed '/^[[:space:]]*$/d' "$out" 2>/dev/null || true)
  if [ -n "$raw_lines" ]; then
    c1_pass=true
    c1_msg="/home/contents.txt exists and is non-empty."
  else
    c1_msg="/home/contents.txt exists but is empty."
  fi
fi
add_check "Output file /home/contents.txt exists and is non-empty" "$c1_pass" 20 "$c1_msg"

# Check 2 (35 pts): Exact set of all 15 archived files (no directories, no missing/truncated entries)
c2_pass=false
c2_msg="Cannot validate entries until /home/contents.txt is non-empty."
if [ "$c1_pass" = "true" ]; then
  has_dirs=$(printf '%s\n' "$raw_lines" | grep '/$' || true)
  missing=0
  while IFS= read -r exp_path; do
    if ! printf '%s\n' "$raw_lines" | grep -Fxq -- "$exp_path"; then
      missing=$((missing + 1))
    fi
  done <<EOF
$expected
EOF
  line_count=$(printf '%s\n' "$raw_lines" | wc -l | tr -d ' ')
  unique_sorted=$(printf '%s\n' "$raw_lines" | LC_ALL=C sort -u)
  unique_count=$(printf '%s\n' "$unique_sorted" | wc -l | tr -d ' ')
  extras=0
  while IFS= read -r got_path; do
    if ! printf '%s\n' "$expected" | grep -Fxq -- "$got_path"; then
      extras=$((extras + 1))
    fi
  done <<EOF
$unique_sorted
EOF
  if [ -n "$has_dirs" ]; then
    c2_msg="/home/contents.txt includes directory entries ending with '/' (filter them out with grep -v '/\$')."
  elif [ "$missing" -gt 0 ]; then
    c2_msg="Missing ${missing} of 15 archived file path(s) (check hidden files, 0-byte dump/.gitkeep, and filenames with spaces)."
  elif [ "$extras" -gt 0 ]; then
    c2_msg="/home/contents.txt includes ${extras} unexpected entry/entries."
  elif [ "$line_count" -ne "$unique_count" ]; then
    c2_msg="/home/contents.txt contains duplicate entries."
  else
    c2_pass=true
    c2_msg="All 15 archived files (including hidden, 0-byte, and spaced paths) are listed with no directory entries."
  fi
fi
add_check "Exact set of 15 archived file paths listed (no directories)" "$c2_pass" 35 "$c2_msg"

# Check 3 (20 pts): Sorted in standard byte order (LC_ALL=C sort)
c3_pass=false
c3_msg="Cannot check sort order until /home/contents.txt is non-empty."
if [ "$c1_pass" = "true" ]; then
  sorted_raw=$(printf '%s\n' "$raw_lines" | LC_ALL=C sort)
  if [ "$raw_lines" = "$sorted_raw" ] && [ "$c2_pass" = "true" ]; then
    c3_pass=true
    c3_msg="Entries in /home/contents.txt are sorted in standard byte order."
  elif [ "$raw_lines" != "$sorted_raw" ]; then
    c3_msg="Entries in /home/contents.txt are not sorted in byte order (pipe through sort)."
  else
    c3_msg="Sort order check requires the exact set of 15 archived file paths."
  fi
fi
add_check "Paths in /home/contents.txt are sorted in byte order" "$c3_pass" 20 "$c3_msg"

# Check 4 (25 pts): Nothing was extracted and pre-existing files remain untouched
c4_pass=false
bad_orig=0
while IFS='|' read -r rel expected_hash; do
  [ -n "$rel" ] || continue
  if [ ! -f "/home/$rel" ] || [ "$(hash_of "/home/$rel")" != "$expected_hash" ]; then
    bad_orig=$((bad_orig + 1))
  fi
done <<'EOF'
.passwords.txt|6d2b2a29cc3804ed9d52f3626f0ae0e4514283fc65669b34e35801786c83f0fa
README.txt|dc7a8f5d3c362ec96a1c2ebeebc8420f7511a75697ff64b5ff8c7b28c2526ffc
backup.zip|49d0a92d9534997a33e48d2efdc1b829aea3621c98195998384d868fd5ab788a
notes.txt|266f2850e4ba8fe7379a54452dd20577e1d915e6116e95a4c547b1e59af8d1e9
EOF

extracted=0
for leaked in "dump" "minecraft" "Vacation Photos" "old backups" "apple.txt" "Zzz.txt" "db-dump-2026-11-13.sql" "schema.sql" "todo list.txt"; do
  if [ -e "/home/$leaked" ]; then
    extracted=$((extracted + 1))
  fi
done

if [ "$extracted" -gt 0 ]; then
  c4_msg="Found ${extracted} extracted file(s) or folder(s) in /home (do NOT extract backup.zip; only inspect it!)."
elif [ "$bad_orig" -gt 0 ]; then
  c4_msg="${bad_orig} pre-existing file(s) in /home (backup.zip, notes.txt, README.txt, or .passwords.txt) were modified or overwritten."
else
  c4_pass=true
  c4_msg="backup.zip was inspected without extracting, and all pre-existing files remain intact."
fi
add_check "No files extracted and pre-existing /home files untouched" "$c4_pass" 25 "$c4_msg"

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
