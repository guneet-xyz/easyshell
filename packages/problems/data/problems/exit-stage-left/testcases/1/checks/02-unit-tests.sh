#!/bin/sh
echo "[tests] Running 18 unit tests..."
echo "FAIL: test_lasagna_recipe expected 12 sheets, got 11" >&2
exit 1
