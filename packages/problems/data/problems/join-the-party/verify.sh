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

out="/home/leaderboard.csv"
src_customers="/home/customers.csv"
src_orders="/home/orders.csv"
expected_customers_sha="c6ea4f4d5c051077873296e76faca6d2d2df84540433a9bc1e98842fa09ba35d"
expected_orders_sha="6ca8792443e83978929d5610252bcfb9d9fcef4dd00166db10352e209459711d"
expected=$(cat <<'EOF'
Melon Usk,421.00
Dave,100.99
Alice Byte,100.00
Captain Shellbeard,100.00
Grandma,100.00
Priya,99.99
Marco,50.00
Zoe,50.00
Brenda from Finance,10.00
EOF
)

# Check 1 (15 pts): Output file exists, is non-empty, and has no header row
c1_pass=false
c1_msg="File /home/leaderboard.csv does not exist."
raw_lines=""
if [ -f "$out" ]; then
  raw_lines=$(sed '/^[[:space:]]*$/d' "$out" 2>/dev/null || true)
  if [ -z "$raw_lines" ]; then
    c1_msg="/home/leaderboard.csv exists but is empty."
  else
    first_line=$(printf '%s\n' "$raw_lines" | sed -n '1p')
    if printf '%s\n' "$first_line" | grep -Eiq '^(name|customer_id|order_id),'; then
      c1_msg="/home/leaderboard.csv must not include a header row (got: ${first_line})."
    else
      c1_pass=true
      c1_msg="/home/leaderboard.csv exists, is non-empty, and has no header row."
    fi
  fi
fi
add_check "Output file /home/leaderboard.csv exists without a header row" "$c1_pass" 15 "$c1_msg"

# Check 2 (35 pts): Exact set of paying customers and two-decimal totals
c2_pass=false
c2_msg="Cannot verify customer totals until /home/leaderboard.csv is valid."
if [ "$c1_pass" = "true" ]; then
  got_sorted=$(printf '%s\n' "$raw_lines" | LC_ALL=C sort)
  exp_sorted=$(printf '%s\n' "$expected" | LC_ALL=C sort)
  if [ "$got_sorted" = "$exp_sorted" ]; then
    c2_pass=true
    c2_msg="All 9 customers with orders have exact two-decimal totals, and zero-order customers are excluded."
  elif printf '%s\n' "$raw_lines" | grep -Eq '^(Kevin|The Intern|Agent X),'; then
    c2_msg="Output includes customer(s) with zero orders (Kevin, The Intern, or Agent X must be excluded)."
  elif printf '%s\n' "$raw_lines" | grep -Evq ',[0-9]+\.[0-9]{2}$'; then
    c2_msg="One or more totals do not have exactly two decimal places (use printf \"%.2f\")."
  else
    line_count=$(printf '%s\n' "$raw_lines" | wc -l | tr -d ' ')
    c2_msg="Joined customer totals do not match /home/customers.csv and /home/orders.csv (got ${line_count} rows; expected 9)."
  fi
fi
add_check "Paying customers and two-decimal totals match accurately" "$c2_pass" 35 "$c2_msg"

# Check 3 (35 pts): Rows sorted by total descending, ties broken alphabetically by name
c3_pass=false
c3_msg="Cannot verify leaderboard ordering until customer totals match."
if [ "$c2_pass" = "true" ]; then
  if [ "$raw_lines" = "$expected" ]; then
    c3_pass=true
    c3_msg="Rows are sorted by total descending with alphabetical tie-breaking."
  else
    c3_msg="Totals are correct, but rows are not sorted by total descending then name ascending (use sort -t, -k2,2nr -k1,1)."
  fi
fi
add_check "Rows are sorted by total descending then name ascending" "$c3_pass" 35 "$c3_msg"

# Check 4 (15 pts): Original /home/customers.csv and /home/orders.csv are intact
c4_pass=false
c4_msg="Original input CSV file(s) are missing."
if [ -f "$src_customers" ] && [ -f "$src_orders" ]; then
  got_cust_sha=$(sha256sum "$src_customers" | awk '{print $1}')
  got_ord_sha=$(sha256sum "$src_orders" | awk '{print $1}')
  if [ "$got_cust_sha" = "$expected_customers_sha" ] && [ "$got_ord_sha" = "$expected_orders_sha" ]; then
    c4_pass=true
    c4_msg="Original /home/customers.csv and /home/orders.csv are intact."
  else
    c4_msg="Input CSV fixture(s) were modified; leave /home/customers.csv and /home/orders.csv untouched."
  fi
fi
add_check "Original /home/customers.csv and /home/orders.csv are preserved intact" "$c4_pass" 15 "$c4_msg"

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
