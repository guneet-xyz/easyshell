#!/bin/sh
set -u

score=0
max_score=100

REPO=/srv/service-repo

# Check 1 (25 pts): On release/v2 with clean working tree and security fix applied in auth.sh
c1_pass=false
c1_msg="Repository /srv/service-repo is missing or not a valid Git repository."
if git -C "$REPO" rev-parse --is-inside-work-tree >/dev/null 2>&1; then
  branch=$(git -C "$REPO" branch --show-current 2>/dev/null || true)
  status=$(git -C "$REPO" status --porcelain 2>/dev/null || true)
  if [ "$branch" != "release/v2" ]; then
    c1_msg="Repository must be checked out on branch release/v2."
  elif [ -n "$status" ]; then
    c1_msg="Working tree in /srv/service-repo is not clean; commit or ignore all pending changes."
  elif [ ! -f "$REPO/auth.sh" ] || ! grep -Fq 'min_len=16' "$REPO/auth.sh"; then
    c1_msg="Security fix from hotfix/auth is not present in /srv/service-repo/auth.sh."
  else
    c1_pass=true
    c1_msg="Security fix commit is cleanly applied and committed on release/v2."
    score=$((score + 25))
  fi
fi

# Check 2 (25 pts): Experimental commit from hotfix/auth was NOT merged or cherry-picked
c2_pass=false
c2_msg="Repository /srv/service-repo is missing."
if git -C "$REPO" rev-parse --is-inside-work-tree >/dev/null 2>&1; then
  if [ -e "$REPO/experimental.flag" ]; then
    c2_msg="Experimental file experimental.flag is present; cherry-pick only the security commit, do not merge hotfix/auth."
  elif git -C "$REPO" merge-base --is-ancestor hotfix/auth release/v2 2>/dev/null; then
    c2_msg="Branch hotfix/auth was merged into release/v2 instead of cherry-picking only the security fix."
  elif [ ! -f "$REPO/feature.txt" ] || [ "$(cat "$REPO/feature.txt" 2>/dev/null)" != "stable-v2" ]; then
    c2_msg="File feature.txt was altered by the experimental commit."
  else
    c2_pass=true
    c2_msg="Experimental commit from hotfix/auth was cleanly excluded from release/v2."
    score=$((score + 25))
  fi
fi

# Check 3 (25 pts): .env is untracked in Git while remaining intact on disk
c3_pass=false
c3_msg="Repository /srv/service-repo is missing."
if git -C "$REPO" rev-parse --is-inside-work-tree >/dev/null 2>&1; then
  if git -C "$REPO" ls-files --error-unmatch .env >/dev/null 2>&1; then
    c3_msg="File .env is still tracked in Git; run git rm --cached .env and commit."
  elif [ ! -f "$REPO/.env" ]; then
    c3_msg="Local file /srv/service-repo/.env was deleted from disk; use git rm --cached .env to preserve it."
  elif ! grep -Fxq 'API_SECRET=prod-secret-7482' "$REPO/.env" || ! grep -Fxq 'DB_HOST=127.0.0.1' "$REPO/.env"; then
    c3_msg="Local file /srv/service-repo/.env does not have its original contents intact."
  else
    c3_pass=true
    c3_msg=".env is untracked in Git while preserved intact on disk."
    score=$((score + 25))
  fi
fi

# Check 4 (25 pts): .gitignore contains .env, ignores .env, and preserves *.log
c4_pass=false
c4_msg="File /srv/service-repo/.gitignore does not exist."
if [ -f "$REPO/.gitignore" ] && git -C "$REPO" rev-parse --is-inside-work-tree >/dev/null 2>&1; then
  if ! git -C "$REPO" check-ignore -q .env 2>/dev/null; then
    c4_msg="File .env is not ignored by /srv/service-repo/.gitignore."
  elif ! grep -Fxq '*.log' "$REPO/.gitignore"; then
    c4_msg="Existing *.log rule was removed from /srv/service-repo/.gitignore."
  elif [ -n "$(git -C "$REPO" status --porcelain -- .gitignore 2>/dev/null || true)" ]; then
    c4_msg="Changes to .gitignore have not been committed."
  else
    c4_pass=true
    c4_msg=".gitignore ignores .env, preserves *.log, and is cleanly committed."
    score=$((score + 25))
  fi
fi

overall=false
if [ "$score" -eq "$max_score" ]; then
  overall=true
fi

printf '{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"Security fix cherry-picked onto clean release/v2","passed":%s,"weight":25,"message":"%s"},{"name":"Experimental commit excluded from release/v2","passed":%s,"weight":25,"message":"%s"},{"name":".env untracked in Git but preserved on disk","passed":%s,"weight":25,"message":"%s"},{"name":".gitignore updated and committed for .env","passed":%s,"weight":25,"message":"%s"}]}\n' \
  "$overall" "$score" "$max_score" \
  "$c1_pass" "$c1_msg" \
  "$c2_pass" "$c2_msg" \
  "$c3_pass" "$c3_msg" \
  "$c4_pass" "$c4_msg"

if [ "$overall" = "true" ]; then
  exit 0
fi
exit 1
