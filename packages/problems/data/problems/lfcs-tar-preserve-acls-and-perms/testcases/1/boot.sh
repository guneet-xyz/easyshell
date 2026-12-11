#!/usr/bin/env bash
set -euo pipefail

# Apply initial POSIX ACL at container startup (OCI layers strip xattrs/ACLs).
setfacl -m u:auditor:r-- /srv/project/reports/audit.txt
