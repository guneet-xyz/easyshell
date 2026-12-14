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

check_manifest() {
  _manifest="$1"
  _bad=0
  while IFS='|' read -r rel expected_hash; do
    [ -n "$rel" ] || continue
    _target="/home/$rel"
    if [ ! -f "$_target" ] || [ "$(hash_of "$_target")" != "$expected_hash" ]; then
      _bad=$((_bad + 1))
    fi
  done <<EOF
$_manifest
EOF
  printf '%d' "$_bad"
}

visible_manifest=$(cat <<'EOF'
box/note.txt|b13767fd39099ffbebb20d9ec441e0ad1e6e2003dd92fd8131b87b7ae7052958
box/smaller-box/even-smaller-box/socks.txt|691c71902d787156ef5c17ff1cc3b30b3fc3659bcdfae285b6e035574581845f
box/smaller-box/note.txt|8f2b0e2c2cd7cd383d96a6b06142f4ea3899787391260fbe6358d92534c06855
card.txt|4be122cc97172917813e27747007777ecc93e3515c6f22beb37704d01ffb5bb1
sweater/sweater.txt|e545adfbd30f74953966f8a377cf3964c8a3d411479581d4e87dc0f22bc5791a
EOF
)

hidden_manifest=$(cat <<'EOF'
.cookies/secret-recipe.txt|081ec39fe70bd5cfe83638b6384cb64d7b05695df6f7e2f8e5e31fe41ff2a1e4
.money-for-you.txt|ff2a57bc0244f027f3ee95e1d2934a5332355fb84b8fe53d7b28d440286e8c98
EOF
)

sibling_manifest=$(cat <<'EOF'
thank-you-note-draft.txt|49244b2aa78af1dcb391888a6f869c0df16ee3b50fa200e3a373042d60a3d088
wishlist.txt|9972148f14babcd88c6a3300bb3aae1fd5444714292df90ae584788b39fb39c1
EOF
)

# Check 1 (30 pts): All visible files extracted with exact paths and contents
c1_pass=false
vis_bad=$(check_manifest "$visible_manifest")
if [ "$vis_bad" -eq 0 ]; then
  c1_pass=true
  c1_msg="All 5 visible present files (card.txt, nested boxes, socks, sweater) were extracted accurately."
else
  c1_msg="${vis_bad} of 5 visible present file(s) are missing or altered under /home."
fi
add_check "Visible files and nested folders extracted into /home" "$c1_pass" 30 "$c1_msg"

# Check 2 (25 pts): Hidden files and hidden folders extracted accurately
c2_pass=false
hid_bad=$(check_manifest "$hidden_manifest")
if [ "$hid_bad" -eq 0 ]; then
  c2_pass=true
  c2_msg="Hidden files (.money-for-you.txt and .cookies/secret-recipe.txt) were extracted accurately."
else
  c2_msg="${hid_bad} of 2 hidden present file(s) are missing under /home (extract directly into /home instead of moving with *)."
fi
add_check "Hidden files and hidden folders extracted into /home" "$c2_pass" 25 "$c2_msg"

# Check 3 (25 pts): present.tar.gz and any intermediate archive cleaned up
c3_pass=false
if [ -e /home/present.tar.gz ]; then
  c3_msg="/home/present.tar.gz still exists; remove the wrapping paper once unpacked."
elif [ -e /home/present.tar ]; then
  c3_msg="Intermediate file /home/present.tar still exists; delete it too."
else
  c3_pass=true
  c3_msg="present.tar.gz and any intermediate tar files have been removed."
fi
add_check "Wrapping archive present.tar.gz (and any present.tar) removed" "$c3_pass" 25 "$c3_msg"

# Check 4 (20 pts): Pre-existing sibling files remain completely intact
c4_pass=false
sib_bad=$(check_manifest "$sibling_manifest")
if [ "$sib_bad" -eq 0 ]; then
  c4_pass=true
  c4_msg="Pre-existing files (wishlist.txt and thank-you-note-draft.txt) remain intact."
else
  c4_msg="${sib_bad} pre-existing file(s) (wishlist.txt or thank-you-note-draft.txt) were removed or modified."
fi
add_check "Pre-existing sibling files in /home remain untouched" "$c4_pass" 20 "$c4_msg"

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
