#!/bin/sh
set -u

score=0
max_score=100

# Check 1 (20 pts): Local group developers exists
c1_pass=false
c1_msg="Local group developers does not exist."
if getent group developers >/dev/null 2>&1; then
  c1_pass=true
  c1_msg="Local group developers exists."
  score=$((score + 20))
fi

# Check 2 (20 pts): User carol identity, UID 2100, GECOS, shell, home dir
c2_pass=false
c2_msg="User carol does not exist."
_passwd=$(getent passwd carol 2>/dev/null || true)
if [ -n "$_passwd" ]; then
  _uid=$(printf '%s\n' "$_passwd" | cut -d: -f3)
  _gecos=$(printf '%s\n' "$_passwd" | cut -d: -f5 | cut -d, -f1)
  _home=$(printf '%s\n' "$_passwd" | cut -d: -f6)
  _shell=$(printf '%s\n' "$_passwd" | cut -d: -f7)
  _err=""
  if [ "$_uid" != "2100" ]; then
    _err="${_err}UID must be 2100. "
  fi
  if [ "$_gecos" != "Carol Engineer" ]; then
    _err="${_err}GECOS comment must be Carol Engineer. "
  fi
  if [ "$_shell" != "/bin/bash" ]; then
    _err="${_err}Login shell must be /bin/bash. "
  fi
  if [ "$_home" != "/home/carol" ] || [ ! -d /home/carol ] || [ -L /home/carol ]; then
    _err="${_err}Home directory /home/carol is missing. "
  else
    _howner=$(stat -c '%U' /home/carol 2>/dev/null || true)
    if [ "$_howner" != "carol" ]; then
      _err="${_err}Home directory /home/carol must be owned by carol. "
    fi
  fi
  if [ -z "$_err" ]; then
    c2_pass=true
    c2_msg="User carol exists with UID 2100, comment Carol Engineer, shell /bin/bash, and home /home/carol."
    score=$((score + 20))
  else
    c2_msg=$(printf '%s' "$_err" | sed 's/ $//')
  fi
fi

# Check 3 (20 pts): carol has developers as a supplementary group
c3_pass=false
c3_msg="User carol is not a supplementary member of group developers."
if [ -n "$_passwd" ] && getent group developers >/dev/null 2>&1; then
  _pgrp=$(id -ng carol 2>/dev/null || true)
  _members=$(getent group developers 2>/dev/null | cut -d: -f4)
  if [ "$_pgrp" = "developers" ]; then
    c3_msg="Group developers must be a supplementary group (-G), not carol primary group (-g)."
  elif printf ',%s,\n' "$_members" | grep -Fq ',carol,'; then
    c3_pass=true
    c3_msg="User carol belongs to developers as a supplementary group."
    score=$((score + 20))
  fi
fi

# Check 4 (20 pts): Password aging min=7, max=90, warn=14
c4_pass=false
c4_msg="Password aging for carol is not configured (expected min=7, max=90, warn=14)."
_shadow=$(getent shadow carol 2>/dev/null || true)
if [ -n "$_shadow" ]; then
  _min=$(printf '%s\n' "$_shadow" | cut -d: -f4)
  _max=$(printf '%s\n' "$_shadow" | cut -d: -f5)
  _warn=$(printf '%s\n' "$_shadow" | cut -d: -f6)
  if [ "$_min" = "7" ] && [ "$_max" = "90" ] && [ "$_warn" = "14" ]; then
    c4_pass=true
    c4_msg="Password aging for carol matches min=7, max=90, warn=14."
    score=$((score + 20))
  else
    c4_msg="Password aging mismatch: expected min=7, max=90, warn=14 in /etc/shadow."
  fi
fi

# Check 5 (20 pts): Account expiration date is 2030-12-31
c5_pass=false
c5_msg="Account expiration date for carol is not set to 2030-12-31."
if [ -n "$_shadow" ]; then
  _exp=$(printf '%s\n' "$_shadow" | cut -d: -f8)
  _expected_days=$(($(date -u -d '2030-12-31' +%s) / 86400))
  if [ "$_exp" = "$_expected_days" ]; then
    c5_pass=true
    c5_msg="Account expiration date for carol is set to 2030-12-31."
    score=$((score + 20))
  fi
fi

overall=false
if [ "$score" -eq "$max_score" ]; then
  overall=true
fi

printf '{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"Local group developers exists","passed":%s,"weight":20,"message":"%s"},{"name":"User carol UID, comment, shell, and home","passed":%s,"weight":20,"message":"%s"},{"name":"Supplementary group developers membership","passed":%s,"weight":20,"message":"%s"},{"name":"Password aging policy (7/90/14)","passed":%s,"weight":20,"message":"%s"},{"name":"Account expiration date 2030-12-31","passed":%s,"weight":20,"message":"%s"}]}\n' \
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
