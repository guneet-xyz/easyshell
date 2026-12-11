#!/bin/sh
set -u

score=0
max_score=100

SRC=/srv/web-src
DST=/srv/web-mirror

# Check 1 (25 pts): Required files mirrored directly into /srv/web-mirror with matching content
c1_pass=false
c1_msg="Required files were not mirrored directly into /srv/web-mirror."
if [ -e "$DST/web-src" ]; then
  c1_msg="Found nested /srv/web-mirror/web-src (missing trailing slash on /srv/web-src/)."
elif [ -f "$DST/index.html" ] && [ -f "$DST/bin/deploy-hook.sh" ] && [ -f "$DST/assets/logo.svg" ]; then
  if cmp -s "$SRC/index.html" "$DST/index.html" && \
     cmp -s "$SRC/bin/deploy-hook.sh" "$DST/bin/deploy-hook.sh" && \
     cmp -s "$SRC/assets/logo.svg" "$DST/assets/logo.svg"; then
    c1_pass=true
    c1_msg="Required files mirrored directly into /srv/web-mirror with identical contents."
    score=$((score + 25))
  else
    c1_msg="One or more mirrored files do not match the source contents."
  fi
fi

# Check 2 (25 pts): Permissions, timestamps, and symlink preserved
c2_pass=false
c2_msg="Permissions, modification timestamps, or symlink were not preserved."
if [ -f "$DST/bin/deploy-hook.sh" ] && [ -f "$DST/index.html" ] && [ -L "$DST/current" ]; then
  src_hook_mod=$(stat -c '%a' "$SRC/bin/deploy-hook.sh" 2>/dev/null || true)
  dst_hook_mod=$(stat -c '%a' "$DST/bin/deploy-hook.sh" 2>/dev/null || true)
  src_hook_ts=$(stat -c '%Y' "$SRC/bin/deploy-hook.sh" 2>/dev/null || true)
  dst_hook_ts=$(stat -c '%Y' "$DST/bin/deploy-hook.sh" 2>/dev/null || true)
  src_idx_ts=$(stat -c '%Y' "$SRC/index.html" 2>/dev/null || true)
  dst_idx_ts=$(stat -c '%Y' "$DST/index.html" 2>/dev/null || true)
  link_target=$(readlink "$DST/current" 2>/dev/null || true)
  if [ "$src_hook_mod" = "$dst_hook_mod" ] && [ "$dst_hook_mod" = "750" ] && \
     [ "$src_hook_ts" = "$dst_hook_ts" ] && [ "$src_idx_ts" = "$dst_idx_ts" ] && \
     [ "$link_target" = "assets/logo.svg" ]; then
    c2_pass=true
    c2_msg="Permissions (0750), modification timestamps, and relative symlink preserved."
    score=$((score + 25))
  fi
fi

# Check 3 (25 pts): Stale destination files deleted
c3_pass=false
c3_msg="Stale files still exist in /srv/web-mirror (run rsync with --delete)."
if [ ! -e "$DST/stale-old.html" ] && [ ! -e "$DST/old-dir" ]; then
  c3_pass=true
  c3_msg="Stale files and directories removed from /srv/web-mirror."
  score=$((score + 25))
fi

# Check 4 (25 pts): *.tmp files and .cache directories excluded
c4_pass=false
c4_msg="Excluded *.tmp files or .cache directories were copied into /srv/web-mirror."
leaked=$(find "$DST" \( -name '*.tmp' -o -name '.cache' \) 2>/dev/null || true)
if [ -z "$leaked" ]; then
  c4_pass=true
  c4_msg="All *.tmp files and .cache directories were cleanly excluded."
  score=$((score + 25))
fi

overall=false
if [ "$score" -eq "$max_score" ]; then
  overall=true
fi

printf '{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"Source files mirrored directly into /srv/web-mirror","passed":%s,"weight":25,"message":"%s"},{"name":"Permissions, timestamps, and symlinks preserved","passed":%s,"weight":25,"message":"%s"},{"name":"Stale destination files deleted","passed":%s,"weight":25,"message":"%s"},{"name":"*.tmp files and .cache/ directories excluded","passed":%s,"weight":25,"message":"%s"}]}\n' \
  "$overall" "$score" "$max_score" \
  "$c1_pass" "$c1_msg" \
  "$c2_pass" "$c2_msg" \
  "$c3_pass" "$c3_msg" \
  "$c4_pass" "$c4_msg"

if [ "$overall" = "true" ]; then
  exit 0
fi
exit 1
