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

visible_manifest=$(cat <<'EOF'
Q3 report/budget (do not open).csv|3509f89a8bcd383974d4fe0f2bbfc82e55f47db4cd7a8b7f1138049e11c1b5a8
Q3 report/final FINAL v2.txt|e481448f831a608647cc14b229921557c71f15a29989964d966ecf2968293a82
README.md|bcaa460f376ec76b163b0ed32bf776570d290162e6cc1d77a635b6ee893a8c3a
docs/ARCHITECTURE.md|313b83317a83c6090b058c583dc40291f5e62e123d305480878961e4c65e15e3
logs/today.log|75a8439ce9bba39a1a06d1c1bdd10cd6d74dd5f2f7f4affc8839e1dee4a76d94
main.py|657f48834f70413822732360dddb1baf1f591d32941859c0d845c1db83fbee36
meeting notes.txt|acca5caaa0646079058061277614e29989c2666d5dfbc85136dfcd9a79485d2f
pyproject.toml|08470add16dd48535e36ecdd48038c7153ec0acd36a60bc5d084dff9c75ffb80
requirements.txt|74ca097f2d22759906870def6bfc7755a177a09b8b35080869ce59e772ae22ff
src/__init__.py|e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855
src/app.py|1ca429d798b954f78df2d49cd01f8e48f9dad44817d875f9575747f1f909974a
src/app/__init__.py|e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855
src/app/main.py|8c27e4c9db265e095aee1a6bf4d643fd83cbc9db204cb1ee7ad3151f14027882
src/main.py|09a32954763001ad22e617150bd94b00efbf116a6a0ed3788aa29e64f369551f
src/utils/math.py|af626eb7a9c3d865bc4d7d84f96982d7349f4931c403286d23603d85e6552442
src/utils/strings.py|e8f333a06b198ea88dea8fff9e498828526305f5fa33851aa28a1d8068294959
tests/test_math.py|5ffb719f136aca4b8d04cb666d9f22ea8f139ac38c6ef4f5c6db79d27115ddf7
EOF
)

hidden_manifest=$(cat <<'EOF'
.config/.token|613ab10c97c47a9b807ef03e68dee9066557f47bb8f224d32cff1f32aeaa6caa
.config/settings.json|a139c412cae29911940ae1fefef8d5b1add11af43233e8dc5281b8103dac018c
.env.example|1a5663c719a242d0d69bfe211c5dd89c49594ba5b121b35a9123259a0def83d4
.gitignore|295aa1f18923880afebb2e08aa70a8c4f285cc52baea238b8d2864d10e45d825
.vscode/extensions.json|6a3f376581fd5846caea5d5b5ce137ca491a6d2a9a1c7e0d3b55f400b8e2b0d8
logs/.keep|e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855
src/.cache/results.txt|3d916c4dc0a2614d27c187e4fea8619937d448d08de97fe6c919b3bc08dc8687
EOF
)

check_tree_manifest() {
  _root="$1"
  _manifest="$2"
  _bad=0
  while IFS='|' read -r rel expected_hash; do
    [ -n "$rel" ] || continue
    _target="$_root/$rel"
    if [ ! -f "$_target" ] || [ "$(hash_of "$_target")" != "$expected_hash" ]; then
      _bad=$((_bad + 1))
    fi
  done <<EOF
$_manifest
EOF
  printf '%d' "$_bad"
}

# Check 1 (20 pts): /home/project.bak exists as a sibling directory (not nested)
c1_pass=false
c1_msg="Directory /home/project.bak does not exist."
if [ -d /home/project.bak ]; then
  if [ -e /home/project.bak/project ]; then
    c1_msg="/home/project.bak/project exists; copy project/ directly to project.bak/ instead of nesting it inside."
  else
    c1_pass=true
    c1_msg="Directory /home/project.bak exists without unwanted nesting."
  fi
elif [ -e /home/project.bak ]; then
  c1_msg="/home/project.bak exists but is not a directory."
fi
add_check "Directory /home/project.bak exists (not nested)" "$c1_pass" 20 "$c1_msg"

# Check 2 (25 pts): Original /home/project and sibling files remain completely intact
c2_pass=false
if [ ! -d /home/project ]; then
  c2_msg="Original directory /home/project is missing (use cp, not mv!)."
else
  orig_vis_bad=$(check_tree_manifest /home/project "$visible_manifest")
  orig_hid_bad=$(check_tree_manifest /home/project "$hidden_manifest")
  orig_count=$(find /home/project -type f 2>/dev/null | wc -l | tr -d ' ')
  sib_bad=0
  while IFS='|' read -r rel expected_hash; do
    [ -n "$rel" ] || continue
    if [ ! -f "/home/$rel" ] || [ "$(hash_of "/home/$rel")" != "$expected_hash" ]; then
      sib_bad=$((sib_bad + 1))
    fi
  done <<'EOF'
coffee-order.txt|325e998b50e245ccf911737615c7435a8db86e80658cb4648b5410439e8bf219
lessons-learned.txt|227fb23de516252e74d8ac83badde7efd37b3278456f2cc55ac79cf594232da5
sticky note.txt|dc478e6537e8d5456d6c41713b4e2ed55a6ee63d27f4f62a5ca5ae08ce9dbf28
EOF
  if [ "$orig_vis_bad" -eq 0 ] && [ "$orig_hid_bad" -eq 0 ] && [ "$orig_count" -eq 24 ] && [ "$sib_bad" -eq 0 ]; then
    c2_pass=true
    c2_msg="Original /home/project (all 24 files) and sibling files remain completely intact."
  else
    c2_msg="Original /home/project or sibling files were modified or removed."
  fi
fi
add_check "Original /home/project and sibling files remain intact" "$c2_pass" 25 "$c2_msg"

# Check 3 (30 pts): All visible, spaced, and empty files copied accurately to /home/project.bak
c3_pass=false
c3_msg="Directory /home/project.bak is missing."
if [ "$c1_pass" = "true" ]; then
  bak_vis_bad=$(check_tree_manifest /home/project.bak "$visible_manifest")
  if [ "$bak_vis_bad" -eq 0 ]; then
    c3_pass=true
    c3_msg="All 17 visible, spaced, and empty files are accurately backed up in /home/project.bak."
  else
    c3_msg="${bak_vis_bad} of 17 visible, spaced, or empty file(s) are missing or differ in /home/project.bak."
  fi
fi
add_check "Visible, spaced, and empty files copied to /home/project.bak" "$c3_pass" 30 "$c3_msg"

# Check 4 (25 pts): All hidden files and hidden folders copied accurately with no extra files
c4_pass=false
c4_msg="Directory /home/project.bak is missing."
if [ "$c1_pass" = "true" ]; then
  bak_hid_bad=$(check_tree_manifest /home/project.bak "$hidden_manifest")
  bak_count=$(find /home/project.bak -type f 2>/dev/null | wc -l | tr -d ' ')
  if [ "$bak_hid_bad" -gt 0 ]; then
    c4_msg="${bak_hid_bad} of 7 hidden file(s) are missing from /home/project.bak (avoid cp -r project/* which skips dotfiles)."
  elif [ "$bak_count" -ne 24 ]; then
    c4_msg="/home/project.bak contains ${bak_count} files instead of the expected 24."
  else
    c4_pass=true
    c4_msg="All 7 hidden files and hidden directories are accurately backed up in /home/project.bak."
  fi
fi
add_check "Hidden files and hidden directories copied to /home/project.bak" "$c4_pass" 25 "$c4_msg"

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
