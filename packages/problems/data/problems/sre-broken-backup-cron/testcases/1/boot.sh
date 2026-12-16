#!/usr/bin/env bash
set -euo pipefail

# Create a stale lockfile from a dead PID so the incident reproduces cleanly at container boot
printf '99999\n' > /var/run/sre-backup.lock
