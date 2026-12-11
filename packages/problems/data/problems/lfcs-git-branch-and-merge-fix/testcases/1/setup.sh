#!/usr/bin/env bash
set -euo pipefail

rm -rf /srv/repo
mkdir -p /srv/repo
cd /srv/repo

git init -b main
git config user.name "Lab Operator"
git config user.email "operator@easyshell.local"

cat <<'EOF' > config.env
APP_NAME=inventory
LOG_LEVEL=info
EOF

cat <<'EOF' > app.sh
#!/usr/bin/env bash
set -euo pipefail
echo "Starting inventory service"
EOF
chmod +x app.sh

git add config.env app.sh
git commit -m "chore: initial inventory service"

git checkout -b feature/metrics
cat <<'EOF' > config.env
APP_NAME=inventory
LOG_LEVEL=info
METRICS_ENABLED=true
EOF

cat <<'EOF' > app.sh
#!/usr/bin/env bash
set -euo pipefail
echo "Starting inventory service"
echo "Metrics exporter enabled"
EOF

git add config.env app.sh
git commit -m "feat: enable metrics exporter"

git checkout main
cat <<'EOF' > config.env
APP_NAME=inventory
LOG_LEVEL=info
CACHE_TTL=300
EOF

cat <<'EOF' > app.sh
#!/usr/bin/env bash
set -euo pipefail
echo "Starting inventory service"
echo "Cache layer initialized"
EOF

git add config.env app.sh
git commit -m "feat: add cache layer"

# Start the merge so the student lands in an active conflict on both files
git merge feature/metrics || true
