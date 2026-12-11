#!/usr/bin/env bash
set -euo pipefail

# Misconfigure /etc/nsswitch.conf so dns precedes files.
if grep -q '^hosts:' /etc/nsswitch.conf; then
  sed -i 's/^hosts:.*/hosts:          dns files/' /etc/nsswitch.conf
else
  printf 'hosts:          dns files\n' >> /etc/nsswitch.conf
fi
