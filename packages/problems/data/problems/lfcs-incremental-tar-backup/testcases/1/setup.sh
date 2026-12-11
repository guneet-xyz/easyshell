#!/usr/bin/env bash
set -euo pipefail

rm -rf /srv/docs /srv/backups /srv/restored /var/lib/doc-changes.applied
mkdir -p /srv/docs/guides /srv/docs/specs /srv/backups /srv/restored/docs

cat <<'EOF' > /srv/docs/README.md
# Operations Documentation
Release: v1.0
Owner: platform-storage
EOF

cat <<'EOF' > /srv/docs/guides/deploy.md
# Deployment Guide
1. Run preflight checks.
2. Push signed artifacts.
3. Verify health endpoint.
EOF

cat <<'EOF' > /srv/docs/guides/deprecated.md
# Legacy Deploy Guide (Deprecated)
This file will be removed in the next documentation update.
EOF

cat <<'EOF' > /srv/docs/specs/api.yaml
openapi: "3.1.0"
info:
  title: Storage API
  version: "1.0"
EOF

cat <<'EOF' > /usr/local/bin/apply-doc-changes.sh
#!/usr/bin/env bash
set -euo pipefail

if [ -f /var/lib/doc-changes.applied ]; then
  echo "Documentation changes have already been applied."
  exit 0
fi

# Ensure filesystem timestamps advance past Level-0 snapshot second
sleep 1

cat <<'DOC' > /srv/docs/README.md
# Operations Documentation
Release: v2.0
Owner: platform-storage
Notes: Updated after staged change rollout.
DOC

cat <<'DOC' > /srv/docs/specs/api.yaml
openapi: "3.1.0"
info:
  title: Storage API
  version: "2.0"
DOC

rm -f /srv/docs/guides/deprecated.md

cat <<'DOC' > /srv/docs/guides/rollback.md
# Rollback Runbook
1. Halt active deployments.
2. Restore Level-0 and Level-1 tar backups in order.
3. Verify diff matches production snapshot.
DOC

touch /var/lib/doc-changes.applied
echo "Applied staged changes to /srv/docs."
EOF
chmod 0755 /usr/local/bin/apply-doc-changes.sh
