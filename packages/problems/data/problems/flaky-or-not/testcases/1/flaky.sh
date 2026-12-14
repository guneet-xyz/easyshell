#!/bin/sh
STATE="/var/tmp/.flaky-attempts"
count=0
if [ -f "$STATE" ]; then
  count=$(cat "$STATE" 2>/dev/null || echo 0)
fi
count=$((count + 1))
printf '%s\n' "$count" > "$STATE"

case "$count" in
  1)
    echo "Attempt 1: network hiccup!"
    echo "ERROR: transient failure (exit 1)" >&2
    exit 1
    ;;
  2)
    echo "Attempt 2: server sneezed unexpectedly!"
    echo "ERROR: transient failure (exit 2)" >&2
    exit 2
    ;;
  3)
    echo "Attempt 3: DNS took a coffee break!"
    echo "ERROR: transient failure (exit 42)" >&2
    exit 42
    ;;
  4)
    echo "Attempt 4: cosmic ray flipped a bit!"
    echo "ERROR: command mysteriously vanished (exit 127)" >&2
    exit 127
    ;;
  5)
    echo "Attempt 5: tripped on the finish line!"
    echo "ERROR: almost there (exit 1)" >&2
    exit 1
    ;;
  *)
    echo "DEBUG: connection stabilized after $count attempts" >&2
    echo "TOKEN: flaky-finally-flew-4829"
    exit 0
    ;;
esac
