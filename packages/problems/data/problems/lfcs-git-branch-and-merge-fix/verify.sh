#!/bin/sh
set -u

score=0
max_score=100

REPO=/srv/repo

# Check 1 (25 pts): Merge commit completed cleanly on main integrating feature/metrics
c1_pass=false
c1_msg="Repository /srv/repo is missing or not a valid Git repository."
if git -C "$REPO" rev-parse --is-inside-work-tree >/dev/null 2>&1; then
  branch=$(git -C "$REPO" branch --show-current 2>/dev/null || true)
  status=$(git -C "$REPO" status --porcelain 2>/dev/null || true)
  parents=$(git -C "$REPO" rev-list --parents -n 1 HEAD 2>/dev/null || true)
  parent_count=$(printf '%s\n' "$parents" | awk '{print NF - 1}')
  if [ "$branch" != "main" ]; then
    c1_msg="Repository must be checked out on branch main."
  elif [ -f "$REPO/.git/MERGE_HEAD" ]; then
    c1_msg="Merge is still in progress; stage resolved files and run git commit."
  elif [ -n "$status" ]; then
    c1_msg="Working tree in /srv/repo is not clean."
  elif [ "${parent_count:-0}" -lt 2 ]; then
    c1_msg="HEAD on main is not a merge commit."
  elif ! git -C "$REPO" merge-base --is-ancestor feature/metrics main 2>/dev/null; then
    c1_msg="Branch feature/metrics is not merged into main."
  else
    c1_pass=true
    c1_msg="Merge commit on main cleanly integrates feature/metrics with a clean working tree."
    score=$((score + 25))
  fi
fi

# Check 2 (25 pts): config.env keeps both features with zero conflict markers
c2_pass=false
c2_msg="File /srv/repo/config.env does not exist."
if [ -f "$REPO/config.env" ]; then
  if grep -Eq '^(<<<<<<<|=======|>>>>>>>)' "$REPO/config.env"; then
    c2_msg="/srv/repo/config.env still contains Git merge conflict markers."
  elif ! grep -Fxq 'APP_NAME=inventory' "$REPO/config.env" || ! grep -Fxq 'LOG_LEVEL=info' "$REPO/config.env"; then
    c2_msg="/srv/repo/config.env is missing base settings APP_NAME=inventory or LOG_LEVEL=info."
  elif ! grep -Fxq 'METRICS_ENABLED=true' "$REPO/config.env"; then
    c2_msg="/srv/repo/config.env is missing METRICS_ENABLED=true from feature/metrics."
  elif ! grep -Fxq 'CACHE_TTL=300' "$REPO/config.env"; then
    c2_msg="/srv/repo/config.env is missing CACHE_TTL=300 from main."
  else
    c2_pass=true
    c2_msg="/srv/repo/config.env keeps both CACHE_TTL=300 and METRICS_ENABLED=true cleanly."
    score=$((score + 25))
  fi
fi

# Check 3 (25 pts): app.sh keeps both features, passes bash -n, zero conflict markers
c3_pass=false
c3_msg="File /srv/repo/app.sh does not exist."
if [ -f "$REPO/app.sh" ]; then
  if grep -Eq '^(<<<<<<<|=======|>>>>>>>)' "$REPO/app.sh"; then
    c3_msg="/srv/repo/app.sh still contains Git merge conflict markers."
  elif ! bash -n "$REPO/app.sh" >/dev/null 2>&1; then
    c3_msg="/srv/repo/app.sh failed bash -n syntax validation."
  elif ! grep -Fq 'Starting inventory service' "$REPO/app.sh"; then
    c3_msg="/srv/repo/app.sh is missing the base startup message."
  elif ! grep -Fq 'Metrics exporter enabled' "$REPO/app.sh"; then
    c3_msg="/srv/repo/app.sh is missing the metrics message from feature/metrics."
  elif ! grep -Fq 'Cache layer initialized' "$REPO/app.sh"; then
    c3_msg="/srv/repo/app.sh is missing the cache message from main."
  else
    c3_pass=true
    c3_msg="/srv/repo/app.sh passes syntax checks and preserves both features without conflict markers."
    score=$((score + 25))
  fi
fi

# Check 4 (25 pts): Annotated tag v1.0.0 points to main HEAD
c4_pass=false
c4_msg="Tag v1.0.0 does not exist in /srv/repo."
if git -C "$REPO" rev-parse -q --verify refs/tags/v1.0.0 >/dev/null 2>&1; then
  tag_type=$(git -C "$REPO" cat-file -t refs/tags/v1.0.0 2>/dev/null || true)
  tag_target=$(git -C "$REPO" rev-list -n 1 v1.0.0 2>/dev/null || true)
  head_sha=$(git -C "$REPO" rev-parse HEAD 2>/dev/null || true)
  if [ "$tag_type" != "tag" ]; then
    c4_msg="Tag v1.0.0 is a lightweight tag; create an annotated tag with git tag -a."
  elif [ -z "$head_sha" ] || [ "$tag_target" != "$head_sha" ]; then
    c4_msg="Annotated tag v1.0.0 does not point to the current HEAD merge commit on main."
  else
    c4_pass=true
    c4_msg="Annotated tag v1.0.0 points to the completed merge commit on main."
    score=$((score + 25))
  fi
fi

overall=false
if [ "$score" -eq "$max_score" ]; then
  overall=true
fi

printf '{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"Merge commit completed cleanly on main","passed":%s,"weight":25,"message":"%s"},{"name":"config.env resolved keeping both features","passed":%s,"weight":25,"message":"%s"},{"name":"app.sh resolved cleanly and passes bash -n","passed":%s,"weight":25,"message":"%s"},{"name":"Annotated tag v1.0.0 points to merge commit","passed":%s,"weight":25,"message":"%s"}]}\n' \
  "$overall" "$score" "$max_score" \
  "$c1_pass" "$c1_msg" \
  "$c2_pass" "$c2_msg" \
  "$c3_pass" "$c3_msg" \
  "$c4_pass" "$c4_msg"

if [ "$overall" = "true" ]; then
  exit 0
fi
exit 1
