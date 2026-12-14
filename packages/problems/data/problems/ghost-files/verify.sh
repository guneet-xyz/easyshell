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

# Check 1 (40 pts): Zero empty regular files remain anywhere under /home/project
c1_pass=false
if [ ! -d /home/project ]; then
  c1_msg="Directory /home/project is missing!"
else
  remaining_empty=$(find /home/project -type f -empty 2>/dev/null || true)
  if [ -z "$remaining_empty" ]; then
    c1_pass=true
    c1_msg="All 28 empty 0-byte ghost files under /home/project have been banished."
  else
    rem_count=$(printf '%s\n' "$remaining_empty" | wc -l | tr -d ' ')
    c1_msg="${rem_count} empty 0-byte file(s) still remain under /home/project (check hidden files, nested folders, and filenames with spaces)."
  fi
fi
add_check "No 0-byte regular files remain under /home/project" "$c1_pass" 40 "$c1_msg"

# Check 2 (35 pts): All 17 non-empty files (including 1-byte files & decoy empty.txt) remain intact
c2_pass=false
bad_kept=0
missing_onebyte=0
while IFS='|' read -r rel expected_hash; do
  [ -n "$rel" ] || continue
  target="/home/project/$rel"
  if [ ! -f "$target" ] || [ "$(hash_of "$target")" != "$expected_hash" ]; then
    bad_kept=$((bad_kept + 1))
    case "$rel" in
      boo.txt | invisible-ink.txt | scratch/newline.txt)
        missing_onebyte=$((missing_onebyte + 1))
        ;;
    esac
  fi
done <<'EOF'
.secret-diary.txt|ccd35e5d4065e3cb3d0a3e7cc2cb68d4be93d273137deabfffe8f667d378c190
.vimrc|fd2b22bb975425fd7417e2df8bbcf9dd9ae226ea77153e7cfc9dda245c34ddfe
Makefile|bf2340725952b1ff8a7e5b29dae8439e2645e29bd15dff5b516888a5803576a0
README.txt|c2e343e34a0daa92cf5b753f5958bf9c466fe7a4753573ebe1fc7b9a5666c0e8
assets/logo.txt|c810e69db07a03c79558d358f5282f0de33e48ddcecba5d61c369163ea5379d1
boo.txt|01ba4719c80b6fe911b091a7c05124b64eeece964e09c058ef8f9805daca546b
docs/guide.txt|0cf44fa0f41e1810d28ed1310a8d2377d698ed311d4e6d3c889b9138282c17ea
empty.txt|20d64e182a854cf3fd0338e0fe8f5e42a862b0dc146c9d0cb8d5be62c3db0b25
game.c|5803cf5ee19c6d57e47a7a27691c6efcf214d3a0ed56fd5d029840a9d1e530a3
invisible-ink.txt|36a9e7f1c95b82ffb99743e0c5c4ce95d83c9a430aac59f84ef3cbfab6145068
notes.txt|2a574a77aed7080821863ecb7d0fb0ce421a4e502468ab76728b4582d2ab973b
notes/meeting notes.txt|4e953a2cf7150de7841526a0f51fce6f35af046c6570ef6befd30a79dda23dd7
scratch/keep-me.txt|c5336bd763fb4a0b79d293588dedec7a204d786c1678e816e9b4385e46b66190
scratch/newline.txt|01ba4719c80b6fe911b091a7c05124b64eeece964e09c058ef8f9805daca546b
src/main.c|7c6cf67d72e7f75512a98c52b6d370e76caabd47bf2a506c8b53cd1c68406acd
tests/run.sh|74f8465242c3e8829751feb2870015a8eb981340e833f67990ee6ee653cb2779
very/deep/haunted/crypt/of the/treasure.txt|a1c5c72af8fd1e8b84b501b38f36c0df0d3041cb303da721d0ff134d0e1a2286
EOF

if [ "$bad_kept" -eq 0 ]; then
  c2_pass=true
  c2_msg="All 17 non-empty files (including 1-byte files, hidden files, and decoy empty.txt) remain intact."
elif [ "$missing_onebyte" -gt 0 ]; then
  c2_msg="${bad_kept} non-empty file(s) missing or modified, including ${missing_onebyte} 1-byte file(s) (match only 0-byte files with -empty or -size 0)."
else
  c2_msg="${bad_kept} non-empty file(s) under /home/project were removed or modified."
fi
add_check "All 17 non-empty files remain completely intact" "$c2_pass" 35 "$c2_msg"

# Check 3 (25 pts): All 17 directories (including newly-empty ones) still exist
c3_pass=false
missing_dirs=0
while IFS= read -r rel_dir; do
  [ -n "$rel_dir" ] || continue
  if [ ! -d "/home/project/$rel_dir" ]; then
    missing_dirs=$((missing_dirs + 1))
  fi
done <<'EOF'
.config
.trash
assets
build
docs
docs/drafts
notes
scratch
src
src/old
tests
very
very/deep
very/deep/haunted
very/deep/haunted/crypt
very/deep/haunted/crypt/of the
very/deep/haunted/crypt/of the/ancient
EOF

if [ "$missing_dirs" -eq 0 ]; then
  c3_pass=true
  c3_msg="All 17 directories under /home/project (including directories that became empty) remain intact."
else
  c3_msg="${missing_dirs} directory/directories under /home/project were deleted (include -type f so empty folders are never removed)."
fi
add_check "All directories (including newly-empty folders) preserved" "$c3_pass" 25 "$c3_msg"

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
