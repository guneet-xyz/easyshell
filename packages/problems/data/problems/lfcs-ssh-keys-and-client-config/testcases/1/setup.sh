#!/usr/bin/env bash
set -euo pipefail

if ! id -u deployops >/dev/null 2>&1; then
  useradd -m -s /bin/bash deployops
fi

rm -rf /home/deployops/.ssh
