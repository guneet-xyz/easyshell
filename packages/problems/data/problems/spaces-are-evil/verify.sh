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

renamed_manifest=$(cat <<'EOF'
_leading_space.txt|e69b55b9e144ed19159f17f482e1d003dc4183f9fe96e23b83173520909418e5
$HOME_sweet_$HOME.txt|be2b9edff04e0523e794a4ab8da813e4ad6625e2215b1bc5c76719389bc5dd3b
Q3___numbers.csv|e1462838068a8919dd8914c19a51c1e518f37da62218ff7a7142c748fdfcd938
final_report_(FINAL)_v2.txt|0197b15975fa97d994a921efaec540cd2befdecd8a94c3c41167a2382767f911
final_report.txt|7f35824b761de96f01e4de1adf4084c5f77e4f35ebe8d6736d6c0fb3aa2d6d37
it's_$5_off.txt|5f8c30526ded85102fdca40b62af027bc561f927240f4326eacd51e0f9054814
meeting_notes.txt|da04ab1ad93c9093bb0ab2eabcd317f9cc4118df59114af409f790a66d70c4ce
my_cat__photo.png|15d9136bc95e63aab548eb58742ab4109c97a3770ceff8005a550f475f209d1e
new_logo.png|c4afaffcb892b3774d103bea91eb69d5f4578ac868915adea33cce96f25dc3d3
press_release.txt|68b1779d75bd6fe50815caf5f5800180a6cbf4d0b5eabdfb4dfb63d481533dee
team_brainstorm_-_do_not_delete.md|a6f86d5395df65524412fd15988b10f233ea0337503f3b3f25307a83667b909f
trailing_space.txt_|819e96fdb932838e15f7eec297e363a5e96dfcb6a9a1c0f00749e5d52cb44a1e
why_(just_why).txt|91939b5282cce855da05751cbecfb45d1c0a018d136e87b1e349aa8fbaa3acfa
EOF
)

untouched_top_manifest=$(cat <<'EOF'
README.txt|bda52539408f661f5ae664d6b057dca13bd338b13fd30ad140a1c72f194aa8e6
budget.csv|832da7afb2099900e0303c53ba60ce82442dd3aebd2e377d7b03be38d9c898f0
fine_already.txt|e276b8461c0dfdba3843da9f5967223ad40ccef3dcc2ec6748b6e0564c09dd0e
notes.txt|831d37efca941e27863bc5b6573fd1e7c0386f81f18da31b31e9be5857ac1d44
EOF
)

subdir_manifest=$(cat <<'EOF'
Marketing Assets/brand guide.txt|54492d9867005048ba05425c23625ec66ea0aa5ada0219b4958ef5ce94c63b5a
Marketing Assets/old logo.png|b03362b3ad1d3796095e1230a18c345177b4d6f435c41c5cfe7b20e8f7f372f1
archive/old draft.txt|899a91c9d1187035cd7330e87307dd082937f842f16fab6b94e6dee9c0f1dab7
archive/readme.txt|bdb22f86a0ca43d34e2a7fda4a050b65952c4778f122199d43e987d1c9cfe3aa
EOF
)

check_manifest() {
  _manifest="$1"
  _bad=0
  while IFS='|' read -r rel exp; do
    [ -n "$rel" ] || continue
    if [ ! -f "/home/$rel" ] || [ "$(hash_of "/home/$rel")" != "$exp" ]; then
      _bad=$((_bad + 1))
    fi
  done <<EOF
$_manifest
EOF
  printf '%d' "$_bad"
}

# Check 1 (30 pts): All 13 spaced top-level files renamed with _ and identical contents
c1_pass=false
renamed_bad=$(check_manifest "$renamed_manifest")
if [ "$renamed_bad" -eq 0 ]; then
  c1_pass=true
  c1_msg="All 13 spaced top-level files (including multi-space, leading/trailing spaces, and \$/'/() characters) are renamed accurately."
else
  c1_msg="${renamed_bad} of 13 renamed top-level file(s) are missing or differ in content (quote \"\$f\" and preserve every space as '_')."
fi
add_check "All 13 spaced top-level files renamed with underscores" "$c1_pass" 30 "$c1_msg"

# Check 2 (20 pts): Zero spaced regular files remain directly in /home
c2_pass=false
leftover=$(find /home -maxdepth 1 -type f -name '* *' 2>/dev/null | wc -l | tr -d ' ')
if [ "$leftover" -eq 0 ] && [ "$c1_pass" = "true" ]; then
  c2_pass=true
  c2_msg="No old spaced regular files remain directly in /home."
elif [ "$leftover" -gt 0 ]; then
  c2_msg="${leftover} regular file(s) with spaces still remain directly in /home (use mv, not cp)."
else
  c2_msg="Ensure all 13 renamed files exist before clearing originals."
fi
add_check "No spaced regular files remain directly in /home" "$c2_pass" 20 "$c2_msg"

# Check 3 (25 pts): Unspaced top-level files untouched and exact top-level file count (17)
c3_pass=false
top_bad=$(check_manifest "$untouched_top_manifest")
top_count=$(find /home -maxdepth 1 -type f ! -name '.ash_history' ! -name '.sh_history' ! -name '.bash_history' 2>/dev/null | wc -l | tr -d ' ')
if [ "$top_bad" -eq 0 ] && [ "$top_count" -eq 17 ]; then
  c3_pass=true
  c3_msg="All 4 unspaced top-level files remain intact with exact top-level count (17)."
elif [ "$top_bad" -gt 0 ]; then
  c3_msg="${top_bad} unspaced top-level file(s) were modified or removed."
else
  c3_msg="Found ${top_count} top-level files in /home instead of the expected 17."
fi
add_check "Unspaced top-level files untouched and no extra files" "$c3_pass" 25 "$c3_msg"

# Check 4 (25 pts): Subdirectories (including 'Marketing Assets') and all nested files untouched
c4_pass=false
sub_bad=$(check_manifest "$subdir_manifest")
sub_count=$(find /home -mindepth 2 -type f 2>/dev/null | wc -l | tr -d ' ')
if [ -d "/home/Marketing Assets" ] && [ ! -e "/home/Marketing_Assets" ] && [ -d "/home/archive" ] && \
   [ "$sub_bad" -eq 0 ] && [ "$sub_count" -eq 4 ]; then
  c4_pass=true
  c4_msg="Subdirectories 'Marketing Assets/' and 'archive/' and all 4 nested files remain untouched."
elif [ -e "/home/Marketing_Assets" ] || [ ! -d "/home/Marketing Assets" ]; then
  c4_msg="Directory 'Marketing Assets' was renamed or removed! Check [ -f \"\$f\" ] so directories are skipped."
else
  c4_msg="Nested files inside subdirectories were modified or renamed (touch only regular files directly in /home)."
fi
add_check "Subdirectories and nested files remain untouched" "$c4_pass" 25 "$c4_msg"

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
