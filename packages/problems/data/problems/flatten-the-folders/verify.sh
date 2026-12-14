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

# Check 1 (20 pts): No regular files remain in subdirectories of /home/inbox/ (empty dirs allowed)
c1_pass=false
if [ ! -d /home/inbox ]; then
  c1_msg="Directory /home/inbox is missing."
else
  nested=$(find /home/inbox -mindepth 2 -type f 2>/dev/null || true)
  if [ -z "$nested" ]; then
    c1_pass=true
    c1_msg="No regular files remain nested inside subdirectories of /home/inbox/."
  else
    rem_count=$(printf '%s\n' "$nested" | wc -l | tr -d ' ')
    c1_msg="${rem_count} regular file(s) still remain inside subdirectories of /home/inbox/."
  fi
fi
add_check "No regular files remain in subdirectories of /home/inbox/" "$c1_pass" 20 "$c1_msg"

# Check 2 (35 pts): Standard, deeply nested, and extensionless files flattened accurately
std_manifest=$(cat <<'EOF'
2024-q3-clients-acme-draft.txt|210acfb6c4e8cdbeefe850abcb91a2071ac7369e244c292ffa96e9bff9c60ac2
2024-q3-clients-acme-final-FINAL-invoice.pdf|737750049d6f12fe02b4d5778106265147d3f9fcc70b23be32648ec1461326fd
2024-q4-memo.txt|62febf455c11763090f7561749b02b0a2d65dc5348f69f4f3aed37a7bc9f036f
acme-contract.txt|e9866a7be5d369b7533ab0670e73cae0376a6f089e42fc67a6622ade01207502
acme-invoice.pdf|7ddb8ee535f68e18b57aa7f7a3d1b2ca2a13fe7bca400a6cf56d16548a35f12e
globex-invoice.pdf|344b818c6e03c8bb5e3c68e34fe3c12c064a13f4692d19093cd5731e9b0bd926
globex-quote.txt|76725aea9c683ec2725cda12a6dd922c8b1ef54b92cfee88b208fa839c034506
initech-2024-TPS-COVER-SHEET|954e051e03e10dd04d2d8e1a975d67d4218411f8818710f7d4d15f11a0d41027
initech-2024-invoice.pdf|eed1e575c9464740d1f175f68cc8b5a3c23c2e07daede7e3fe9988438baa6667
old-old-old-older-oldest.txt|6fdfd0d3b47b8232b1a98e920845085587ba624d3a5d878697a75dd86bea403a
EOF
)

c2_pass=false
std_bad=$(check_manifest /home/inbox "$std_manifest")
if [ "$std_bad" -eq 0 ]; then
  c2_pass=true
  c2_msg="All 10 standard, deeply nested, and extensionless files are flattened with intact contents."
else
  c2_msg="${std_bad} of 10 standard/deeply-nested/extensionless flattened file(s) are missing or have wrong names/contents (replace EVERY / with -)."
fi
add_check "Standard, deeply nested, and extensionless files flattened" "$c2_pass" 35 "$c2_msg"

# Check 3 (25 pts): Hidden files, hidden-folder files, and spaced paths flattened accurately
edge_manifest=$(cat <<'EOF'
.archive-2023-invoice.pdf|6912c0368cdade4734096d157ef09af0cba57942bdadd533f2e7cbf10512a0a7
Cat Pictures-Mr Whiskers-at the beach.jpg|5f25b2e40d5cc3d1a76ebbd66a24b690f8d12eb17d1efe1ab9b5281e1f724588
Q3 Reports-Board Meeting-slides v7 FINAL.txt|bd9c3a7df78e121d596a34d153d90d4e65cc5977f3fe33db685a58536a3569b4
Q3 Reports-final draft (2).pdf|e0a21188336b5f041538f7ae68173df538cc93f61a56e2525e611436c90a084c
acme-.DS_Store|e1f57578d9a58fd642a4fa7c72209e3e0c2f45c513e334502b480c22e189d8c7
globex-.DS_Store|23b450f8cd52c975f172059877667e13c884981ec69ed5f84d2291e2eb7c5526
EOF
)

c3_pass=false
edge_bad=$(check_manifest /home/inbox "$edge_manifest")
if [ "$edge_bad" -eq 0 ]; then
  c3_pass=true
  c3_msg="All 6 hidden, hidden-folder, and spaced-path files are flattened accurately."
else
  c3_msg="${edge_bad} of 6 hidden or spaced flattened file(s) are missing or misnamed (quote paths and include hidden files/dirs)."
fi
add_check "Hidden files, hidden-folder files, and spaced paths flattened" "$c3_pass" 25 "$c3_msg"

# Check 4 (20 pts): Top-level inbox/ files and /home/notes.txt remain intact, no extra files
kept_manifest=$(cat <<'EOF'
inbox/README.txt|f3f0e193ea49529cb173d300323e9caff9d3212581476d2fa6a62107c77afab7
inbox/invoice.pdf|ebd3ad8dbdca66cbc2ab80d8bcf060beb68b78de84eb663409b7743dcee1ffd1
inbox/top level file.txt|1fc4796d16eb965ac40b613a10490854cc90f8c28057c611606fa77e95a929c4
inbox/welcome.txt|b6c776f275498c2159221f72fc438f4aef0105cf2b87a7cd4043ae1e476d3099
notes.txt|ab599c6ca18c1783f3f0cc66a02eb761c4f4310af597c4f70f04027f8f732bb5
EOF
)

c4_pass=false
kept_bad=$(check_manifest /home "$kept_manifest")
inbox_total=$(find /home/inbox -type f 2>/dev/null | wc -l | tr -d ' ')
if [ "$kept_bad" -gt 0 ]; then
  c4_msg="One or more top-level /home/inbox/ files or /home/notes.txt were overwritten, moved, or deleted."
elif [ "$inbox_total" -ne 20 ]; then
  c4_msg="/home/inbox contains ${inbox_total} files instead of the expected 20."
else
  c4_pass=true
  c4_msg="All 4 top-level /home/inbox/ files and /home/notes.txt remain intact with no extra files."
fi
add_check "Top-level /home/inbox/ files and /home/notes.txt remain intact" "$c4_pass" 20 "$c4_msg"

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
