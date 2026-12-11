#!/bin/sh
set -u

score=0
max_score=100

user_in_group() {
  _u="$1"
  _g="$2"
  _groups=$(id -nG "$_u" 2>/dev/null || true)
  for _grp in $_groups; do
    if [ "$_grp" = "$_g" ]; then
      return 0
    fi
  done
  return 1
}

# Check 1 (20 pts): User former exists and password is locked
c1_pass=false
c1_msg="User former does not exist."
_passwd=$(getent passwd former 2>/dev/null || true)
if [ -n "$_passwd" ]; then
  _hash=$(getent shadow former 2>/dev/null | cut -d: -f2)
  case "$_hash" in
    !*)
      c1_pass=true
      c1_msg="User former exists and account password is locked."
      score=$((score + 20))
      ;;
    *)
      c1_msg="User former password is not locked (use usermod -L or passwd -l)."
      ;;
  esac
fi

# Check 2 (20 pts): User former shell is /usr/sbin/nologin
c2_pass=false
c2_msg="User former does not exist."
if [ -n "$_passwd" ]; then
  _shell=$(printf '%s\n' "$_passwd" | cut -d: -f7)
  if [ "$_shell" = "/usr/sbin/nologin" ]; then
    c2_pass=true
    c2_msg="User former login shell is set to /usr/sbin/nologin."
    score=$((score + 20))
  else
    c2_msg="User former login shell must be /usr/sbin/nologin."
  fi
fi

# Check 3 (20 pts): User former is removed from sudo group
c3_pass=false
c3_msg="User former does not exist."
if [ -n "$_passwd" ]; then
  if user_in_group former sudo; then
    c3_msg="User former is still a member of the sudo group."
  else
    c3_pass=true
    c3_msg="User former has been removed from the sudo group."
    score=$((score + 20))
  fi
fi

# Check 4 (20 pts): Archived work files (including nested & hidden) exist intact in /srv/archive/former
c4_pass=false
c4_msg="Archive directory /srv/archive/former does not exist."
if [ -d /srv/archive/former ] && [ ! -L /srv/archive/former ]; then
  _missing=""
  if [ ! -f /srv/archive/former/report.txt ] || ! grep -Fq 'Q4 deployment notes and handoff checklist' /srv/archive/former/report.txt 2>/dev/null; then
    _missing="${_missing}report.txt "
  fi
  if [ ! -f /srv/archive/former/scripts/deploy.sh ] || ! grep -Fq 'echo deploying' /srv/archive/former/scripts/deploy.sh 2>/dev/null; then
    _missing="${_missing}scripts/deploy.sh "
  fi
  if [ ! -f /srv/archive/former/.env.bak ] || ! grep -Fq 'ARCHIVE_TAG=handoff-2026' /srv/archive/former/.env.bak 2>/dev/null; then
    _missing="${_missing}.env.bak "
  fi
  if [ -z "$_missing" ]; then
    c4_pass=true
    c4_msg="All work files (report.txt, scripts/deploy.sh, .env.bak) are archived intact in /srv/archive/former."
    score=$((score + 20))
  else
    c4_msg="Missing or incomplete archived files in /srv/archive/former (check nested subdirectories and hidden dotfiles)."
  fi
fi

# Check 5 (20 pts): /srv/archive/former recursively owned by archive:archive
c5_pass=false
c5_msg="Archive directory /srv/archive/former does not exist."
if [ -d /srv/archive/former ] && [ ! -L /srv/archive/former ]; then
  if ! getent passwd archive >/dev/null 2>&1 || ! getent group archive >/dev/null 2>&1; then
    c5_msg="Account archive:archive does not exist."
  else
    _bad=$(find /srv/archive/former \( ! -user archive -o ! -group archive \) 2>/dev/null || true)
    if [ -z "$_bad" ]; then
      c5_pass=true
      c5_msg="/srv/archive/former and all archived contents are owned by archive:archive."
      score=$((score + 20))
    else
      c5_msg="One or more entries under /srv/archive/former are not owned by archive:archive."
    fi
  fi
fi

overall=false
if [ "$score" -eq "$max_score" ]; then
  overall=true
fi

printf '{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"User former account locked","passed":%s,"weight":20,"message":"%s"},{"name":"Login shell set to /usr/sbin/nologin","passed":%s,"weight":20,"message":"%s"},{"name":"Removed former from sudo group","passed":%s,"weight":20,"message":"%s"},{"name":"Work directory archived intact to /srv/archive/former","passed":%s,"weight":20,"message":"%s"},{"name":"Archive recursively owned by archive:archive","passed":%s,"weight":20,"message":"%s"}]}\n' \
  "$overall" "$score" "$max_score" \
  "$c1_pass" "$c1_msg" \
  "$c2_pass" "$c2_msg" \
  "$c3_pass" "$c3_msg" \
  "$c4_pass" "$c4_msg" \
  "$c5_pass" "$c5_msg"

if [ "$overall" = "true" ]; then
  exit 0
fi
exit 1
