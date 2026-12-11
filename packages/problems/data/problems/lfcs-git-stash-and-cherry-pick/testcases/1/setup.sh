#!/usr/bin/env bash
set -euo pipefail

rm -rf /srv/service-repo
mkdir -p /srv/service-repo
cd /srv/service-repo

git init -b release/v2
git config user.name "Lab Operator"
git config user.email "operator@easyshell.local"

cat <<'EOF' > auth.sh
#!/usr/bin/env bash
verify_token() {
  local token="$1"
  [ -n "$token" ]
}
EOF
chmod +x auth.sh

printf 'stable-v2\n' > feature.txt
printf '*.log\n' > .gitignore
cat <<'EOF' > .env
API_SECRET=prod-secret-7482
DB_HOST=127.0.0.1
EOF

git add auth.sh feature.txt .gitignore .env
git commit -m "chore: initialize release/v2"

git checkout -b hotfix/auth

cat <<'EOF' > auth.sh
#!/usr/bin/env bash
verify_token() {
  local token="$1"
  local min_len=16
  [ "${#token}" -ge "$min_len" ]
}
EOF
git add auth.sh
git commit -m "security: enforce strict token validation"

printf 'BETA_UI=true\n' > experimental.flag
printf 'experimental-beta\n' >> feature.txt
git add experimental.flag feature.txt
git commit -m "experiment: prototype beta UI flags"

git checkout release/v2
