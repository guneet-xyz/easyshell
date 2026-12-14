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

out="/home/products.json"
expected_count=14
expected_ids='[1,2,3,4,5,9,10,11,12,13,14,15,16,17]'
expected_sha="cabc6da2349815f2b3c34d68312c9a8715e4eceaea7e3f2d464adaa189093308"

# Check 1 (20 pts): /home/products.json exists and is a valid JSON array
c1_pass=false
c1_msg="File /home/products.json does not exist."
if [ -f "$out" ]; then
  if jq -e 'type == "array"' "$out" >/dev/null 2>&1; then
    c1_pass=true
    c1_msg="/home/products.json exists and contains a valid JSON array."
  else
    c1_msg="/home/products.json is not a valid JSON array (remember jq -s / --slurp)."
  fi
fi
add_check "Output /home/products.json exists and is a valid JSON array" "$c1_pass" 20 "$c1_msg"

# Check 2 (30 pts): All 14 product files (including nested & spaced folders) are included
c2_pass=false
c2_msg="Cannot verify product count until /home/products.json is a valid JSON array."
if [ "$c1_pass" = "true" ]; then
  got_count=$(jq 'length' "$out" 2>/dev/null || echo "0")
  got_sorted_ids=$(jq -c '[.[].id] | sort' "$out" 2>/dev/null || echo "[]")
  if [ "$got_count" -eq "$expected_count" ] && [ "$got_sorted_ids" = "$expected_ids" ]; then
    c2_pass=true
    c2_msg="All ${expected_count} products from /home/products/ (including nested and spaced directories) are present."
  else
    c2_msg="Expected ${expected_count} products with IDs ${expected_ids}, got ${got_count} item(s) (check nested folders and spaces in directory names)."
  fi
fi
add_check "All 14 products from nested and spaced directories are included" "$c2_pass" 30 "$c2_msg"

# Check 3 (35 pts): Array is sorted numerically by id and matches exact product objects
c3_pass=false
c3_msg="Cannot verify ordering and contents until all 14 products are included."
if [ "$c2_pass" = "true" ]; then
  got_ids=$(jq -c '[.[].id]' "$out" 2>/dev/null || echo "[]")
  got_sha=$(jq -cS '.' "$out" 2>/dev/null | sha256sum | awk '{print $1}')
  if [ "$got_ids" != "$expected_ids" ]; then
    c3_msg="Products are not sorted in ascending numeric order by id (got IDs: ${got_ids})."
  elif [ "$got_sha" = "$expected_sha" ]; then
    c3_pass=true
    c3_msg="Products are sorted ascending by numeric id and all fields match exactly."
  else
    c3_msg="Product objects do not match the original JSON contents under /home/products/."
  fi
fi
add_check "Products are sorted ascending by numeric id with exact contents" "$c3_pass" 35 "$c3_msg"

# Check 4 (15 pts): Original /home/products/ files remain untouched
c4_pass=false
bad_src=0
while IFS='|' read -r rel exp_hash; do
  [ -n "$rel" ] || continue
  target="/home/$rel"
  if [ ! -f "$target" ]; then
    bad_src=$((bad_src + 1))
  else
    actual_hash=$(sha256sum "$target" 2>/dev/null | awk '{print $1}')
    if [ "$actual_hash" != "$exp_hash" ]; then
      bad_src=$((bad_src + 1))
    fi
  fi
done <<'EOF'
products/15/product.json|cf04e7dc73b4ef2c0ad6665cd07c31dbede039e50aee1c5f8af5398387623abc
products/16/16.json|f4ac57d8badddcc5c5a7f333ef007edded9292f97e9e10c21d14bd1c283165e6
products/3.json|0c4fc8d7c9a87487034ffe0c4b4757037da8921e4a19ffc96854e665b1758c1e
products/gameboy.json|1e876cea33ef94802399d1ddd75490eda58b97b901bf12f6fee274511a6557a4
products/more products/11/product.json|076f4ce2244e49fc5dc019d00d0f95fc0b3102ee5413851103417e5f7e786aab
products/more products/12/product.json|e7e7e28c155dd62cccd6d68ff1fe6d7a384a54cabd74fa81600dc7896c092857
products/more products/13 and 14/13.json|ff6aa05fd343d61ba3d929a703fb6f785f2a147750be951a933fe8b2700e55ce
products/more products/13 and 14/14.json|10fbdf1c54caa4224584da448063e962ab2c1a78dcc5a2f9fbb7fc9ac379eb45
products/new/anvil.json|56643457fe67b9575af0981d502450ca5bcf506c9d13dfec7a94e5c756fce3a6
products/new/game.json|47152e5f24db55072ec29d5d33e92e32f01f02eef4db132adb9c3a4981bf8962
products/prod_17.json|b9157b8d8733d0b79b724939cefac90021a83e88ff49743ecb6e3490f23cacc2
products/product-1.json|888cb586557c115cc12e98c47269671a7813ea8a15d4bbc26b908fa8920adc3c
products/product-2.json|d9c333310ac983ab70aac8f63aa8c52130424e1f3e7f20f7813d4ba30bbe1565
products/product10.json|81a3887ebe49eece0ad7d5a1bbcbfbc9dabc20fb4cc486673bcb0fa103051fc1
EOF
if [ "$bad_src" -eq 0 ]; then
  c4_pass=true
  c4_msg="All 14 original product files under /home/products/ remain untouched."
else
  c4_msg="${bad_src} original file(s) under /home/products/ were modified or removed."
fi
add_check "Original /home/products/ files remain intact" "$c4_pass" 15 "$c4_msg"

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
