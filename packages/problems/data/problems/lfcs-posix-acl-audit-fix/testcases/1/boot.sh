#!/usr/bin/env bash
set -euo pipefail

# Plant overly permissive ACLs and staleuser access/default entries at startup
# (OCI image layers strip POSIX ACL xattrs across registry push/pull).
setfacl -R -m u:staleuser:rwx,o::rwx /srv/reports
setfacl -d -m u:staleuser:rwx,o::rwx /srv/reports
setfacl -d -m u:staleuser:rwx,o::rwx /srv/reports/2026
