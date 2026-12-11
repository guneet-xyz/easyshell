#!/usr/bin/env bash
set -euo pipefail

# Ensure clean starting state for the shared directory and sudoers drop-in.
mkdir -p /srv
rm -rf /srv/devops /etc/sudoers.d/alice
