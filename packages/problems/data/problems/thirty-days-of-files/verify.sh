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

days_hash="9961d158a7e0e2f990765971a9e490af826c0743b7d603020f34cc8944319fcb"
diary_hash="b493026d8b89ac105746fab492b91e13803b1fb701c0ee1069e8952f1c2315fd"
old_day1_hash="25bad8d6a0f0d5923e3927391daab50fb68fd63025475fbcf46ddc06095c95c5"

# Check 1 (15 pts): /home/journal exists and contains exactly 28 regular files (matching days.txt)
c1_pass=false
if [ ! -d /home/journal ]; then
  c1_msg="Directory /home/journal does not exist."
else
  j_count=$(find /home/journal -maxdepth 1 -type f 2>/dev/null | wc -l | tr -d ' ')
  nested=$(find /home/journal -mindepth 2 2>/dev/null | wc -l | tr -d ' ')
  if [ "$j_count" -eq 28 ] && [ "$nested" -eq 0 ]; then
    c1_pass=true
    c1_msg="/home/journal exists and contains exactly 28 regular files (matching /home/days.txt)."
  elif [ "$j_count" -eq 30 ]; then
    c1_msg="/home/journal contains 30 files, but /home/days.txt specifies 28 days—read the count from /home/days.txt instead of hardcoding 30."
  else
    c1_msg="/home/journal contains ${j_count} file(s) (expected 28, matching /home/days.txt, with no extra files)."
  fi
fi
add_check "/home/journal contains exactly 28 files (matching days.txt)" "$c1_pass" 15 "$c1_msg"

# Check 2 (30 pts): Single-digit days day-01.txt..day-09.txt padded in filename, unpadded in content
c2_pass=false
c2_msg="Directory /home/journal does not exist."
if [ -d /home/journal ]; then
  bad_single=0
  padded_content=0
  unpadded_name=0
  old_day1_left=0
  i=1
  while [ "$i" -le 9 ]; do
    f="/home/journal/day-0${i}.txt"
    exp_hash=$(printf 'Day %d: TODO\n' "$i" | sha256sum | awk '{print $1}')
    if [ -f "/home/journal/day-${i}.txt" ]; then
      unpadded_name=$((unpadded_name + 1))
    fi
    if [ ! -f "$f" ]; then
      bad_single=$((bad_single + 1))
    else
      got_h=$(hash_of "$f")
      if [ "$got_h" != "$exp_hash" ]; then
        bad_single=$((bad_single + 1))
        if [ "$i" -eq 1 ] && [ "$got_h" = "$old_day1_hash" ]; then
          old_day1_left=1
        fi
        if grep -Fxq "Day 0${i}: TODO" "$f" 2>/dev/null; then
          padded_content=$((padded_content + 1))
        fi
      fi
    fi
    i=$((i + 1))
  done
  if [ "$bad_single" -eq 0 ] && [ "$unpadded_name" -eq 0 ]; then
    c2_pass=true
    c2_msg="day-01.txt through day-09.txt have zero-padded filenames and unpadded 'Day N: TODO' contents (including overwritten day-01.txt)."
  elif [ "$unpadded_name" -gt 0 ]; then
    c2_msg="Found unpadded filenames like day-1.txt—zero-pad filenames with printf 'day-%02d.txt'."
  elif [ "$padded_content" -gt 0 ]; then
    c2_msg="Found zero-padded day numbers inside files (e.g. 'Day 01: TODO')—use unpadded 'Day 1: TODO' for contents (avoid seq -w for both)."
  elif [ "$old_day1_left" -eq 1 ]; then
    c2_msg="/home/journal/day-01.txt still has the old optimistic entry—overwrite existing files with >."
  else
    c2_msg="${bad_single} of 9 files (day-01.txt..day-09.txt) are missing or have incorrect contents."
  fi
fi
add_check "day-01.txt..day-09.txt padded filenames & unpadded contents" "$c2_pass" 30 "$c2_msg"

# Check 3 (35 pts): Two-digit days day-10.txt..day-28.txt exist with exact contents
c3_pass=false
c3_msg="Directory /home/journal does not exist."
if [ -d /home/journal ]; then
  bad_double=0
  i=10
  while [ "$i" -le 28 ]; do
    f="/home/journal/day-${i}.txt"
    exp_hash=$(printf 'Day %d: TODO\n' "$i" | sha256sum | awk '{print $1}')
    if [ ! -f "$f" ] || [ "$(hash_of "$f")" != "$exp_hash" ]; then
      bad_double=$((bad_double + 1))
    fi
    i=$((i + 1))
  done
  if [ "$bad_double" -eq 0 ]; then
    c3_pass=true
    c3_msg="All 19 files day-10.txt through day-28.txt exist with exact 'Day N: TODO' contents."
  else
    c3_msg="${bad_double} of 19 files (day-10.txt..day-28.txt) are missing or have incorrect contents."
  fi
fi
add_check "day-10.txt..day-28.txt exist with exact 'Day N: TODO' contents" "$c3_pass" 35 "$c3_msg"

# Check 4 (20 pts): /home/days.txt and /home/diary.txt remain untouched with no stray top-level files
c4_pass=false
top_count=$(find /home -maxdepth 1 -type f ! -name '.ash_history' ! -name '.sh_history' ! -name '.bash_history' 2>/dev/null | wc -l | tr -d ' ')
if [ -f /home/days.txt ] && [ "$(hash_of /home/days.txt)" = "$days_hash" ] && \
   [ -f /home/diary.txt ] && [ "$(hash_of /home/diary.txt)" = "$diary_hash" ] && \
   [ "$top_count" -eq 2 ]; then
  c4_pass=true
  c4_msg="/home/days.txt and /home/diary.txt remain completely intact with no stray files."
else
  c4_msg="/home/days.txt or /home/diary.txt was modified/removed, or stray files were created outside /home/journal/."
fi
add_check "/home/days.txt and /home/diary.txt remain untouched" "$c4_pass" 20 "$c4_msg"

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
