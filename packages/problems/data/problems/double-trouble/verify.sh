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

expected_manifest=$(cat <<'EOF'
Copy of frog.jpg|9957fda58a67fcffd3610d418905014e1c2a81dca52994ea35c41bee5102024e
cat-copy.jpg|04f63f04911a02bf48c1c2ea127f236451c91da1e658f8658c6d29ab33f7849c
doge-no-newline.jpg|a5b014d461ca60d164e9da5bfa2a0b8f856df3629e88c32f9f39a4b3bbecda2f
doge.jpg|206070745de160d4393c0529c33bb90c9ddeec1c5c6395ba9c416acf53293541
frog-2.jpg|5facd4c33cb88391e21c5ecdf7cbdef2dbf23b3e5cef839cd38196423f179c1c
melon usk final FINAL.jpg|2cadd32fd212ea4109e2ebd669c470eec381be90480465b3da628177a32c0b86
not stonks.jpg|4c710cbf4479bc475fa44698e4926c38e860c614912a527008408c25b82279d9
stonks (1).jpg|ccf6277ade42167408507e5b0b460bc8bf7548faf47a8cef713fa44dfd42ed56
EOF
)

# Check 1 (30 pts): No duplicate meme content remains in /home/memes
c1_pass=false
file_count=0
unique_hash_count=0
current_hashes=""
if [ ! -d /home/memes ]; then
  c1_msg="Directory /home/memes is missing!"
else
  file_count=$(find /home/memes -maxdepth 1 -type f 2>/dev/null | wc -l | tr -d ' ')
  if [ "$file_count" -eq 0 ]; then
    c1_msg="/home/memes is empty; keep one copy of each unique meme!"
  else
    current_hashes=$(find /home/memes -maxdepth 1 -type f -exec sha256sum {} + 2>/dev/null | awk '{print $1}')
    unique_hash_count=$(printf '%s\n' "$current_hashes" | LC_ALL=C sort -u | wc -l | tr -d ' ')
    if [ "$file_count" -eq "$unique_hash_count" ]; then
      c1_pass=true
      c1_msg="Zero duplicate files remain in /home/memes (${file_count} unique file(s))."
    else
      dups=$((file_count - unique_hash_count))
      c1_msg="${dups} duplicate file(s) still remain in /home/memes (handle spaces and parentheses in filenames safely)."
    fi
  fi
fi
add_check "No duplicate files remain in /home/memes" "$c1_pass" 30 "$c1_msg"

# Check 2 (35 pts): All 8 unique meme contents are preserved
c2_pass=false
if [ ! -d /home/memes ] || [ -z "$current_hashes" ]; then
  c2_msg="Cannot check preserved meme contents because /home/memes has no files."
else
  missing_contents=0
  while IFS='|' read -r _rel expected_hash; do
    [ -n "$expected_hash" ] || continue
    if ! printf '%s\n' "$current_hashes" | grep -Fxq -- "$expected_hash"; then
      missing_contents=$((missing_contents + 1))
    fi
  done <<EOF
$expected_manifest
EOF
  if [ "$missing_contents" -eq 0 ]; then
    c2_pass=true
    c2_msg="All 8 distinct meme contents (including doge-no-newline.jpg) are preserved."
  else
    c2_msg="${missing_contents} of 8 unique meme content(s) were lost (never delete files purely by filename patterns)."
  fi
fi
add_check "All 8 distinct meme contents are preserved" "$c2_pass" 35 "$c2_msg"

# Check 3 (35 pts): Exact byte-order first filename survived in every group
c3_pass=false
if [ ! -d /home/memes ]; then
  c3_msg="Directory /home/memes is missing."
else
  wrong_survivors=0
  while IFS='|' read -r rel expected_hash; do
    [ -n "$rel" ] || continue
    target="/home/memes/$rel"
    if [ ! -f "$target" ] || [ "$(hash_of "$target")" != "$expected_hash" ]; then
      wrong_survivors=$((wrong_survivors + 1))
    fi
  done <<EOF
$expected_manifest
EOF
  if [ "$wrong_survivors" -eq 0 ] && [ "$file_count" -eq 8 ]; then
    c3_pass=true
    c3_msg="Every group kept its exact byte-order first filename (e.g., 'Copy of frog.jpg', 'cat-copy.jpg', 'stonks (1).jpg', 'melon usk final FINAL.jpg')."
  elif [ "$wrong_survivors" -gt 0 ]; then
    c3_msg="${wrong_survivors} of 8 expected byte-order first survivor(s) are missing (sort ascending in byte order: space < '-' < '.', uppercase < lowercase)."
  else
    c3_msg="/home/memes contains ${file_count} files instead of the exact 8 survivors."
  fi
fi
add_check "Byte-order first filename survived in every duplicate group" "$c3_pass" 35 "$c3_msg"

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
