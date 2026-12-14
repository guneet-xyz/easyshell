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

recipes="/home/recipes.txt"
orig_recipes_hash="e39b8ce9d289e69d7511232a28b74c36adbea3ce334d5f9af751a798cbe65ccf"
expected_recipes_hash="6d8412b7268da688a582b232c002ed0407d0826f7c256a0c64c28e1a46586a85"
shopping_hash="c84fb4b07435a8fd866b67f2232d3a85322b52ee70ecf82f8d4657098cc59547"
ideas_hash="27c07c1454baf98ec78fd26968420645e345b80dfdfba2b5a7a0ce4b7928f27a"

# Check 1 (25 pts): Grandma's original 32 lines remain intact at the start of /home/recipes.txt
c1_pass=false
c1_msg="File /home/recipes.txt does not exist."
if [ -f "$recipes" ]; then
  prefix_hash=$(head -n 32 "$recipes" 2>/dev/null | sha256sum | awk '{print $1}')
  if [ "$prefix_hash" = "$orig_recipes_hash" ]; then
    c1_pass=true
    c1_msg="All 32 original lines of Grandma's recipe book remain intact in order."
  elif [ "$(wc -l < "$recipes" | tr -d ' ')" -lt 32 ]; then
    c1_msg="Grandma's recipes were overwritten! Use >> (append) instead of > (overwrite)."
  else
    c1_msg="The beginning of /home/recipes.txt changed—make sure you append to the end without modifying or prepending before Grandma's recipes."
  fi
fi
add_check "Grandma's original recipes remain intact at the top" "$c1_pass" 25 "$c1_msg"

# Check 2 (25 pts): Last line of /home/recipes.txt is "- 1 pinch of shell magic"
c2_pass=false
c2_msg="File /home/recipes.txt is missing."
if [ -f "$recipes" ]; then
  last_line=$(tail -n 1 "$recipes" 2>/dev/null || true)
  if [ "$last_line" = "- 1 pinch of shell magic" ]; then
    c2_pass=true
    c2_msg="Last line of /home/recipes.txt is \"- 1 pinch of shell magic\"."
  else
    c2_msg="Expected last line \"- 1 pinch of shell magic\", got \"${last_line}\"."
  fi
fi
add_check "Last line of /home/recipes.txt is the secret ingredient" "$c2_pass" 25 "$c2_msg"

# Check 3 (30 pts): Entire /home/recipes.txt matches byte-for-byte
c3_pass=false
c3_msg="File /home/recipes.txt is missing."
if [ -f "$recipes" ]; then
  if [ "$(hash_of "$recipes")" = "$expected_recipes_hash" ]; then
    c3_pass=true
    c3_msg="/home/recipes.txt matches the expected 33-line recipe book byte-for-byte."
  else
    line_count=$(wc -l < "$recipes" | tr -d ' ')
    if [ "$line_count" -gt 33 ]; then
      c3_msg="/home/recipes.txt has ${line_count} lines instead of 33 (did you append the ingredient more than once?)."
    else
      c3_msg="/home/recipes.txt does not match byte-for-byte (check exact text and trailing newline)."
    fi
  fi
fi
add_check "/home/recipes.txt matches expected content byte-for-byte" "$c3_pass" 30 "$c3_msg"

# Check 4 (20 pts): Sibling files remain untouched
c4_pass=false
c4_msg="One or more sibling files (/home/shopping-list.txt, /home/secret-ingredient-ideas.txt) were modified or removed."
if [ -f /home/shopping-list.txt ] && [ "$(hash_of /home/shopping-list.txt)" = "$shopping_hash" ] && \
   [ -f /home/secret-ingredient-ideas.txt ] && [ "$(hash_of /home/secret-ingredient-ideas.txt)" = "$ideas_hash" ]; then
  c4_pass=true
  c4_msg="Sibling files /home/shopping-list.txt and /home/secret-ingredient-ideas.txt remain untouched."
fi
add_check "Sibling files remain untouched" "$c4_pass" 20 "$c4_msg"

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
