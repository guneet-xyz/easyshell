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

# Check 1 (25 pts): 01-monday (both boil and brew succeed — no takeout)
c1_pass=false
f1="/home/mornings/01-monday/result.txt"
h1="b0bcb40626b1af4afc499844ce4aaad71cd1839e1499cf3ec2fc402d1551629d"
if [ ! -f "$f1" ]; then
  c1_msg="Missing /home/mornings/01-monday/result.txt."
elif [ "$(hash_of "$f1")" = "$h1" ]; then
  c1_pass=true
  c1_msg="01-monday/result.txt recorded kettle + coffee with no takeout."
elif grep -q "Ordering takeout" "$f1" 2>/dev/null; then
  c1_msg="01-monday succeeded—do not print Ordering takeout 🍜 when both scripts succeed (use ||, not ;)."
else
  c1_msg="01-monday/result.txt does not match expected output (make sure you group the chain with { ...; } > result.txt)."
fi
add_check "01-monday: kettle & coffee succeed (no takeout)" "$c1_pass" 25 "$c1_msg"

# Check 2 (25 pts): 02-tuesday (kettle fails — brew must NOT run, order takeout)
c2_pass=false
f2="/home/mornings/02-tuesday/result.txt"
h2="2868cfb50b79111366e3d2a4a68331932de3d2527fcd44e42e0467395fb65d8e"
if [ ! -f "$f2" ]; then
  c2_msg="Missing /home/mornings/02-tuesday/result.txt."
elif [ "$(hash_of "$f2")" = "$h2" ]; then
  c2_pass=true
  c2_msg="02-tuesday/result.txt skipped the coffee machine and ordered takeout."
elif grep -q "COLD water" "$f2" 2>/dev/null; then
  c2_msg="The Incident of Last Tuesday happened again! brew-coffee.sh ran on cold water—chain with && before ||."
else
  c2_msg="02-tuesday/result.txt does not match expected output (kettle message followed by Ordering takeout 🍜)."
fi
add_check "02-tuesday: kettle fails — skip coffee, order takeout" "$c2_pass" 25 "$c2_msg"

# Check 3 (25 pts): 03-wednesday (kettle succeeds, brew fails — order takeout)
c3_pass=false
f3="/home/mornings/03-wednesday/result.txt"
h3="cb3d122aa758f53187a79927248517fed3ee892ba67d0881cc41340aea8d7e13"
if [ ! -f "$f3" ]; then
  c3_msg="Missing /home/mornings/03-wednesday/result.txt."
elif [ "$(hash_of "$f3")" = "$h3" ]; then
  c3_pass=true
  c3_msg="03-wednesday/result.txt captured kettle + coffee error + takeout fallback."
elif ! grep -q "Ordering takeout 🍜" "$f3" 2>/dev/null; then
  c3_msg="03-wednesday/result.txt is missing the 'Ordering takeout 🍜' fallback when brew-coffee.sh fails."
else
  c3_msg="03-wednesday/result.txt does not match expected output (include both scripts' output plus Ordering takeout 🍜)."
fi
add_check "03-wednesday: kettle succeeds, coffee fails — order takeout" "$c3_pass" 25 "$c3_msg"

# Check 4 (25 pts): 04-thursday (multi-line success) AND all 8 original scripts remain intact
c4_pass=false
f4="/home/mornings/04-thursday/result.txt"
h4="89cf677662c8a74c7d1e393c1d5fc25db72a897e586ebe1a544c2eeb13113db2"
scripts_bad=0
while IFS='|' read -r rel exp; do
  [ -n "$rel" ] || continue
  if [ ! -f "/home/mornings/$rel" ] || [ "$(hash_of "/home/mornings/$rel")" != "$exp" ]; then
    scripts_bad=$((scripts_bad + 1))
  fi
done <<'EOF'
01-monday/boil-water.sh|708649037f8451f5a9500c4f40137be4be3f477dfe65ae61c752504e87bd59f3
01-monday/brew-coffee.sh|7fff078065f3f59d246f357514f84399b6b2e52098ff0865ffb0e22c2481ac25
02-tuesday/boil-water.sh|ac7e3c6ca82a5a7975f9c57afb5dbd9b4031c21a913666a9c4a3394b0b63ccd5
02-tuesday/brew-coffee.sh|073aa7f876b868e6571a6fbf0c80359f2463922906a42d17f4f95756e8e141b3
03-wednesday/boil-water.sh|cb33122a42547adf1467cba3895e390461f1e32293955700fca4601379ed4432
03-wednesday/brew-coffee.sh|1f1212fb81e06e2e71709f5266e4040f7f17ae930c039b32ca6474e5735da40f
04-thursday/boil-water.sh|e7830ba625c0443fa0d82b97c4407758f356567e1dea1e79cece7e46cd08d98b
04-thursday/brew-coffee.sh|918233cd01cdb3f47c26471968903663c2cc60e7d4109a0886a39da197fb0079
EOF

if [ "$scripts_bad" -gt 0 ]; then
  c4_msg="${scripts_bad} original script(s) under /home/mornings/ were modified or removed."
elif [ ! -f "$f4" ]; then
  c4_msg="Missing /home/mornings/04-thursday/result.txt."
elif [ "$(hash_of "$f4")" = "$h4" ]; then
  c4_pass=true
  c4_msg="04-thursday/result.txt matches multi-line success output and all 8 scripts remain intact."
else
  c4_msg="04-thursday/result.txt does not match expected multi-line kettle + coffee output (no takeout)."
fi
add_check "04-thursday multi-line success and original scripts intact" "$c4_pass" 25 "$c4_msg"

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
