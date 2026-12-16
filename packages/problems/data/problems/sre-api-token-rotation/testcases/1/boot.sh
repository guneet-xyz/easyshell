#!/usr/bin/env bash
set -euo pipefail

# Seed a genuine 401 Unauthorized failure into /var/log/inventory-sync.log
/usr/local/bin/sync-inventory.sh >/dev/null 2>&1 || true
