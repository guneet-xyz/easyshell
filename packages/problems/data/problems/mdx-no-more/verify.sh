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

# Check 1 (25 pts): No .mdx files remain anywhere under /home
c1_pass=false
remaining_mdx=$(find /home -type f -name '*.mdx' 2>/dev/null || true)
if [ -z "$remaining_mdx" ]; then
  c1_pass=true
  c1_msg="No .mdx files remain anywhere under /home."
else
  rem_count=$(printf '%s\n' "$remaining_mdx" | wc -l | tr -d ' ')
  c1_msg="${rem_count} .mdx file(s) still remain under /home (check subdirectories and filenames with spaces)."
fi
add_check "No .mdx files remain anywhere under /home" "$c1_pass" 25 "$c1_msg"

# Check 2 (45 pts): All 9 renamed .md files exist at their expected paths with exact original contents
c2_pass=false
missing=0
corrupted=0
while IFS='|' read -r rel expected_hash; do
  [ -n "$rel" ] || continue
  target="/home/$rel"
  if [ ! -f "$target" ]; then
    missing=$((missing + 1))
  elif [ "$(hash_of "$target")" != "$expected_hash" ]; then
    corrupted=$((corrupted + 1))
  fi
done <<'EOF'
app/bash_tricks.md|e6eb79012b9f7daa76b4bbd7768334c6c983734e61648515ec59ca710360a634
app/networking.commands.md|e2c0560bdcce1bfff6395ed54e021462e06b7c01b574f6d89db16bd21f7ca6cb
intro_to_terminal.md|8adb50e23a82eb3378d4ca21b191504599ad912da59b8ead2401675f37d40010
linux_basics.md|df7d0c818dffd2439237bbf73b05216a2faddfa4060bd0cf6384160d6d7adf79
mdx-docs/migration guide.md|e00a505e0a2417ac07936ba591bacfdede909749aaa0760c3aaf867ac9fe6295
pages/debugging_tips.md|ce7c7d13deee16a81217393e2a39717faf56efefd35fc6fdabe81f29f659252c
pages/terminal-shortcuts.md|0988e729cd34352210aa64e4fcd0c92dfd669d1b7c46a52ab5ea443c946d1934
scripting.md|215021b71332262c2b3a973146ca2eefe463934eb4b0e88a01c320a6bbb265df
src/process_management.md|f5d53a45ba8f752cb96ca168b687622a15bdcb0f2f59d9f9c60eba046c771172
EOF
if [ "$missing" -eq 0 ] && [ "$corrupted" -eq 0 ]; then
  c2_pass=true
  c2_msg="All 9 renamed .md files exist at the right paths (including multi-dot and spaced names) with exact contents."
elif [ "$missing" -gt 0 ]; then
  c2_msg="${missing} of 9 expected renamed .md file(s) are missing (check mdx-docs/migration guide.md and nested folders)."
else
  c2_msg="${corrupted} renamed .md file(s) have altered contents."
fi
add_check "All 9 renamed .md files exist with exact original contents" "$c2_pass" 45 "$c2_msg"

# Check 3 (30 pts): All existing .md and other non-.mdx files remain untouched
c3_pass=false
bad_kept=0
while IFS='|' read -r rel expected_hash; do
  [ -n "$rel" ] || continue
  target="/home/$rel"
  if [ ! -f "$target" ] || [ "$(hash_of "$target")" != "$expected_hash" ]; then
    bad_kept=$((bad_kept + 1))
  fi
done <<'EOF'
blogs/permissions.md|fc5b086433df704d76e2493f0ee7efbcdb187d1923b8926d6c6c8ec7050688b1
commands.json|32cff35d1a7a9433be3efb67bbb3cbff51cd15ec8afff195b557e5d379d0b4a0
mdx-docs/notes.txt|084c579606b91629f5905a6b0255260235cfd64b9348b55edca409e4da89926d
page.md|47f14abb3c5bd95ce163a7347905a4650ff8383c5810ce7dba4e0441214619bb
pages/shell-humor.md|225a54084249d440baedcb7ab2a81ea1a708c5e5db5e672b7b0ba83748e421d1
regex.txt|a47ee50363e20da03c88954b0e73d96d0a2f7f13315cb7b119c1bb2554ffcd2a
src/file-management.md|77409e68b8ff87131f9c545b8931a0167efcf2ae36de6c784bfb38b4f317143d
src/index.html|e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855
EOF
if [ ! -d /home/mdx-docs ]; then
  c3_msg="Directory /home/mdx-docs/ was renamed or removed (only replace the trailing .mdx extension)."
elif [ "$bad_kept" -gt 0 ]; then
  c3_msg="${bad_kept} existing non-.mdx file(s) were modified or removed."
else
  c3_pass=true
  c3_msg="All 8 non-.mdx files and the /home/mdx-docs/ directory remain untouched."
fi
add_check "All non-.mdx files and directories remain untouched" "$c3_pass" 30 "$c3_msg"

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
