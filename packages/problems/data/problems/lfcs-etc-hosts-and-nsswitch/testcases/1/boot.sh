#!/usr/bin/env bash
set -euo pipefail

# Inject stale /etc/hosts entry at container startup (Docker bind-mounts /etc/hosts).
printf '\n198.51.100.99 api.internal api\n' >> /etc/hosts
