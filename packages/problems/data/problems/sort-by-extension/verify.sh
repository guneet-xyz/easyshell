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

# Check 1 (20 pts): No unsorted regular files remain directly inside /home/downloads/
c1_pass=false
if [ ! -d /home/downloads ]; then
  c1_msg="Directory /home/downloads is missing."
else
  top_files=$(find /home/downloads -maxdepth 1 -type f 2>/dev/null || true)
  if [ -z "$top_files" ]; then
    c1_pass=true
    c1_msg="No unsorted files remain directly inside /home/downloads/."
  else
    rem_count=$(printf '%s\n' "$top_files" | wc -l | tr -d ' ')
    c1_msg="${rem_count} file(s) still sit directly inside /home/downloads/ (check hidden files like .DS_Store and .secret-plans.txt)."
  fi
fi
add_check "No unsorted files remain directly in /home/downloads/" "$c1_pass" 20 "$c1_msg"

# Check 2 (35 pts): Standard, multi-dot, spaced, and case-sensitive extension files sorted accurately
std_manifest=$(cat <<'EOF'
JPG/IMG_0001.JPG|a6da1c4b61e18cbf523150d8388cb22c9133451e6c49229dae8e27f4a58d93d4
PDF/Invoice.PDF|209822cba89ba30e945f5e7608a36ff2a4f78954b9dfa80e2e171e6be0896989
TXT/notes.TXT|0b01d477f67fe69e58c31fb1da99fe2e54d1bb7346892d0b6b602c2dac057f9e
csv/budget final.csv|424534fe0eb3aac3167f45c37158e91363362134c281431fada5a6cee9917d38
exe/zoom-installer (1).exe|a88709d1890fd7074877f932ed8c5da8e6705a8e455afc0823e841e37b2de739
exe/zoom-installer.exe|1e1a9f1c63ea3165af1b36de50816d7c398b8cac4738b324cf7a579b31e111e9
gz/archive.tar.gz|79d65b45ba5835e20d664b03dd8d0d59ea13ab4736659c795e64f66deffd38c4
jpg/IMG_0002.jpg|af83c2adf3bf9cd8237802b2d42ec685def4fcdbc013b7efa664767064eb765a
jpg/cat-meme.jpg|e90d7c5a5f5015836805dab3623649af86f36fd44126a6137d9dc0d24d476a0d
mp3/never-gonna-give-you-up.mp3|a9d71158b6ce2c430e767c144d967f700a9151bbf9236de726451dcf68a75af0
pdf/boarding-pass.pdf|0bf60b152957592d7b776f076384c0dc0dd1197a54c9319c50d8abfb0950fa26
pdf/invoice.pdf|0e50e056e22be6377f44cc7bcd0644d66fee686456eb2c04e11c79c483d225d0
pdf/report.v1.0.pdf|756987da87b565e82e4b9fccf0de4ff87bf6c861c114e8a62b15d3d8dfa79f90
pdf/tax-return-2023.pdf|dd93a1223bcbeec67508085237ab63c0cbb770d0336daeb879735b6c34d07bd1
png/Screenshot 2024-03-01 at 10.15.32.png|930a8848fdae67f425a807a4c83bbbea0656964b85f731b2c01482fdfbcd04e6
png/meme (1).png|3a5d1566685fe0c91b12eadd4fd61b0422390b2fe12fe325d5a4cdb3841f2914
png/meme.png|daf8daa329fa22d54abe426415a358cb0793fcac3a69d2389ac9f5b10d38f178
txt/notes.txt|7b1175c4ac2bb44388e94c706486ddc04b313b63440cf971f2cf13d698bc4db4
zip/backup.2024.01.15.zip|5b5929e2dbc1db38093e8de7d293c23fbd5dbb45b3d70b1c9d1a1299f5bba492
EOF
)

c2_pass=false
std_bad=$(check_manifest /home/downloads "$std_manifest")
if [ "$std_bad" -eq 0 ]; then
  c2_pass=true
  c2_msg="All 19 standard, multi-dot, spaced, and case-sensitive extension files are sorted accurately."
else
  c2_msg="${std_bad} of 19 extension files are missing or in the wrong folder (use text after the LAST dot and preserve extension case)."
fi
add_check "Standard, multi-dot, spaced, and case-sensitive files sorted" "$c2_pass" 35 "$c2_msg"

# Check 3 (25 pts): Extensionless and hidden files sorted accurately
edge_manifest=$(cat <<'EOF'
misc/.DS_Store|64000429e56f5cdd394c85e0a05e14ae1230b446fb720571bf3416953010d9ae
misc/CHANGELOG|0cf8811f6d7ad8ee55c9c0e93664b5c13f6fa56b10dfe499805ffb297ad46253
misc/LICENSE|ea9fa81498dc59458eaf1217faf37d8e866724d121a93d4c80bd601787a1e7ef
misc/Makefile|609c67d2becc0cfe5d7a45ba54b9b45eb36f6c791eaf0069a4c7f43ceda82cea
misc/README|77963ea537c0971ecbf7395c4d1bf8be44101ce28a49be5354b3d61c0448c3e2
misc/untitled|e73d885411a52a0d29142e830e104e0cc9252fbb1dc3c92a430ef7c369f089ef
misc/untitled (3)|94452528f338686b9505bc33ff32d0a30e17ce528ba0996c08dde7b9f4cef8e1
txt/.secret-plans.txt|02dc2c4aaedb5a9208156b30067fe96089b510c6679e93a2b8a5ed092cf1702f
EOF
)

c3_pass=false
edge_bad=$(check_manifest /home/downloads "$edge_manifest")
if [ "$edge_bad" -eq 0 ]; then
  c3_pass=true
  c3_msg="All 8 extensionless and hidden files (.DS_Store -> misc/, .secret-plans.txt -> txt/) are sorted accurately."
else
  c3_msg="${edge_bad} of 8 extensionless or hidden file(s) are missing or misfiled (leading dot does not count as an extension)."
fi
add_check "Extensionless and hidden files sorted accurately" "$c3_pass" 25 "$c3_msg"

# Check 4 (20 pts): Pre-existing subdirectories and /home/todo.txt remain intact, no extra files
c4_pass=false
kept_manifest=$(cat <<'EOF'
downloads/pdf/2022-invoice.pdf|02ca189b00e33b6a97879447cb6f1c3963e7dabb66168491738b24716146fbdd
downloads/photos/beach.jpg|24b70e744e11fd54c6e8d1e36f7763f68ca8b8d26e95695405bab917812e44f7
todo.txt|e96d2f4453cae8b2be2d092557c1b3fc15a1ef8d34a3b3dc5b020a8dfb4e57ac
EOF
)
kept_bad=$(check_manifest /home "$kept_manifest")
dl_total=$(find /home/downloads -type f 2>/dev/null | wc -l | tr -d ' ')
if [ "$kept_bad" -gt 0 ]; then
  c4_msg="Pre-existing nested files (downloads/pdf/2022-invoice.pdf, downloads/photos/beach.jpg) or /home/todo.txt were moved or altered."
elif [ "$dl_total" -ne 29 ]; then
  c4_msg="/home/downloads contains ${dl_total} total files instead of the expected 29."
else
  c4_pass=true
  c4_msg="Pre-existing subdirectories and /home/todo.txt remain completely intact with no extra files."
fi
add_check "Pre-existing subdirectories and /home/todo.txt remain intact" "$c4_pass" 20 "$c4_msg"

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
