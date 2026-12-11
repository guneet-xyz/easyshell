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

# Check 1 (20 pts): Local group staff exists
c1_pass=false
c1_msg="Local group staff does not exist."
if getent group staff >/dev/null 2>&1; then
  c1_pass=true
  c1_msg="Local group staff exists."
  score=$((score + 20))
fi

# Check 2 (20 pts): Users sara and tom configured in staff group
c2_pass=true
c2_err=""
for _u in sara tom; do
  _pw=$(getent passwd "$_u" 2>/dev/null || true)
  if [ -z "$_pw" ]; then
    c2_pass=false
    c2_err="${c2_err}User ${_u} does not exist. "
    continue
  fi
  _home=$(printf '%s\n' "$_pw" | cut -d: -f6)
  _shell=$(printf '%s\n' "$_pw" | cut -d: -f7)
  if [ "$_shell" != "/bin/bash" ]; then
    c2_pass=false
    c2_err="${c2_err}User ${_u} shell is not /bin/bash. "
  fi
  if [ -z "$_home" ] || [ ! -d "$_home" ]; then
    c2_pass=false
    c2_err="${c2_err}User ${_u} home directory is missing. "
  fi
  if ! user_in_group "$_u" staff; then
    c2_pass=false
    c2_err="${c2_err}User ${_u} is not in group staff. "
  fi
done
if [ "$c2_pass" = "true" ]; then
  c2_msg="Users sara and tom exist with /bin/bash, home directories, and staff group membership."
  score=$((score + 20))
else
  c2_msg=$(printf '%s' "$c2_err" | sed 's/ $//')
fi

# Check 3 (20 pts): /srv/dropzone exists and is owned by root:staff
c3_pass=false
c3_msg="Directory /srv/dropzone does not exist."
if [ -d /srv/dropzone ] && [ ! -L /srv/dropzone ]; then
  _owner=$(stat -c '%U:%G' /srv/dropzone 2>/dev/null || true)
  if [ "$_owner" = "root:staff" ]; then
    c3_pass=true
    c3_msg="Directory /srv/dropzone is owned by root:staff."
    score=$((score + 20))
  else
    c3_msg="Directory /srv/dropzone must be owned by root:staff."
  fi
fi

# Check 4 (20 pts): /srv/dropzone has mode 1770
c4_pass=false
c4_msg="Directory /srv/dropzone does not exist."
if [ -d /srv/dropzone ] && [ ! -L /srv/dropzone ]; then
  _mode=$(stat -c '%a' /srv/dropzone 2>/dev/null || true)
  if [ "$_mode" = "1770" ]; then
    c4_pass=true
    c4_msg="Directory /srv/dropzone has mode 1770 (sticky bit set, no other access)."
    score=$((score + 20))
  else
    c4_msg="Directory /srv/dropzone must have exact mode 1770 (sticky bit + rwx for owner/group, 0 for others)."
  fi
fi

# Check 5 (20 pts): Behavioral test via su that sara and tom can create files but cannot delete each other's files
c5_pass=false
c5_msg="Cannot run sticky-bit behavior check until users sara, tom, and /srv/dropzone are configured."
if [ "$c2_pass" = "true" ] && [ -d /srv/dropzone ] && [ ! -L /srv/dropzone ]; then
  _p1="/srv/dropzone/.verify-sara-$$"
  _p2="/srv/dropzone/.verify-tom-$$"
  rm -f "$_p1" "$_p2" 2>/dev/null || true
  if ! su -s /bin/sh sara -c "touch '$_p1'" >/dev/null 2>&1; then
    c5_msg="User sara could not create a file in /srv/dropzone."
  elif ! su -s /bin/sh tom -c "touch '$_p2'" >/dev/null 2>&1; then
    c5_msg="User tom could not create a file in /srv/dropzone."
  else
    su -s /bin/sh tom -c "rm -f '$_p1'" >/dev/null 2>&1 || true
    su -s /bin/sh sara -c "rm -f '$_p2'" >/dev/null 2>&1 || true
    if [ -f "$_p1" ] && [ -f "$_p2" ]; then
      c5_pass=true
      c5_msg="Both sara and tom can create files in /srv/dropzone and cannot delete each other's files."
      score=$((score + 20))
    else
      c5_msg="Sticky bit protection failed: one user was able to delete the other user's file in /srv/dropzone."
    fi
  fi
  rm -f "$_p1" "$_p2" 2>/dev/null || true
fi

overall=false
if [ "$score" -eq "$max_score" ]; then
  overall=true
fi

printf '{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"Local group staff exists","passed":%s,"weight":20,"message":"%s"},{"name":"Users sara and tom configured in staff","passed":%s,"weight":20,"message":"%s"},{"name":"/srv/dropzone ownership is root:staff","passed":%s,"weight":20,"message":"%s"},{"name":"/srv/dropzone mode is 1770","passed":%s,"weight":20,"message":"%s"},{"name":"Sticky-bit create and delete protection works","passed":%s,"weight":20,"message":"%s"}]}\n' \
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
