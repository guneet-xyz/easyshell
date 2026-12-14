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

out="/home/users.csv"
src="/home/users.json"
expected_src_sha="ebd18aa83d65c40a48b8ab979254d917d2c91f0810889acb178411f6cfb1ef05"
expected_header='"id","name","email"'
expected_rows=$(cat <<'EOF'
12,"Usk, Melon","melon@chirp.dev"
101,"Dwayne ""The Rock"" Johnson","therock@chirp.dev"
3,"Grandma","grandma.recipes@aol.com"
102,"Shellbeard, Captain","captain@jolly-roger.example"
103,"Conan O'Brien","conan@chirp.dev"
104,"""Agent"" X, Esq.","classified@spy.example"
105,"Bobby ""); DROP TABLE users;--","bobby@tables.example"
106,"Zoë","zoe@chirp.dev"
5,"The Intern","intern@chirp.dev"
8,"Marco","marco@chirp.dev"
EOF
)

# Check 1 (15 pts): Output file exists and is non-empty
c1_pass=false
c1_msg="File /home/users.csv does not exist."
raw_content=""
if [ -f "$out" ]; then
  raw_content=$(sed '/^[[:space:]]*$/d' "$out" 2>/dev/null || true)
  if [ -n "$raw_content" ]; then
    c1_pass=true
    c1_msg="/home/users.csv exists and is non-empty."
  else
    c1_msg="/home/users.csv exists but is empty."
  fi
fi
add_check "Output file /home/users.csv exists and is non-empty" "$c1_pass" 15 "$c1_msg"

# Check 2 (20 pts): Header row matches @csv format
c2_pass=false
c2_msg="Cannot verify header until /home/users.csv is non-empty."
if [ "$c1_pass" = "true" ]; then
  first_line=$(printf '%s\n' "$raw_content" | sed -n '1p')
  if [ "$first_line" = "$expected_header" ]; then
    c2_pass=true
    c2_msg='Header row matches "id","name","email".'
  else
    c2_msg="Header row does not match @csv format (expected \"id\",\"name\",\"email\", got: ${first_line})."
  fi
fi
add_check 'Header row is formatted as "id","name","email"' "$c2_pass" 20 "$c2_msg"

# Check 3 (50 pts): All 10 user rows match exact @csv formatting and input order
c3_pass=false
c3_msg="Cannot verify data rows until /home/users.csv is non-empty."
if [ "$c1_pass" = "true" ]; then
  got_rows=$(printf '%s\n' "$raw_content" | sed '1d')
  if [ "$got_rows" = "$expected_rows" ]; then
    c3_pass=true
    c3_msg="All 10 user rows match exact @csv quoting, escaping, and original order."
  else
    row_count=$(printf '%s\n' "$got_rows" | sed '/^$/d' | wc -l | tr -d ' ')
    if [ "$row_count" -ne 10 ]; then
      c3_msg="Expected 10 user rows after the header, found ${row_count}."
    else
      c3_msg="Data rows do not match expected @csv output (check input order, quoting around commas, and doubled \"\" quotes)."
    fi
  fi
fi
add_check "All 10 user rows match @csv quoting, escaping, and original order" "$c3_pass" 50 "$c3_msg"

# Check 4 (15 pts): Original /home/users.json is intact
c4_pass=false
c4_msg="Original /home/users.json is missing."
if [ -f "$src" ]; then
  got_sha=$(sha256sum "$src" | awk '{print $1}')
  if [ "$got_sha" = "$expected_src_sha" ]; then
    c4_pass=true
    c4_msg="Original /home/users.json is intact."
  else
    c4_msg="Original /home/users.json was modified; leave input fixtures untouched."
  fi
fi
add_check "Original /home/users.json is preserved intact" "$c4_pass" 15 "$c4_msg"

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
