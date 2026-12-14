#!/bin/sh
echo "[smoke] Pinging staging..."
echo "PANIC: staging server is taking a nap (code 42)" >&2
exit 42
