#!/bin/sh
set -u

score=0
max_score=100

# Check 1 (25 pts): /etc/login.defs sets active UMASK to 027 or 0027 without conflicting lines
c1_pass=false
c1_msg="/etc/login.defs does not set UMASK to 027."
if [ -f /etc/login.defs ]; then
  _umasks=$(awk '/^[[:space:]]*UMASK[[:space:]]+/ { print $2 }' /etc/login.defs 2>/dev/null || true)
  if [ -n "$_umasks" ]; then
    _ok=true
    for _val in $_umasks; do
      if [ "$_val" != "027" ] && [ "$_val" != "0027" ]; then
        _ok=false
      fi
    done
    if [ "$_ok" = "true" ]; then
      c1_pass=true
      c1_msg="/etc/login.defs sets active UMASK to 027 with no conflicting UMASK lines."
      score=$((score + 25))
    else
      c1_msg="/etc/login.defs has an active UMASK value other than 027 (remove or update UMASK 022)."
    fi
  fi
fi

# Check 2 (25 pts): /etc/profile.d/umask.sh exists, is readable by regular users, and sets umask 0027/027
c2_pass=false
c2_msg="File /etc/profile.d/umask.sh does not exist."
if [ -f /etc/profile.d/umask.sh ] && [ ! -L /etc/profile.d/umask.sh ]; then
  if ! su -s /bin/sh tester -c 'test -r /etc/profile.d/umask.sh' >/dev/null 2>&1; then
    c2_msg="/etc/profile.d/umask.sh is not readable by non-root users (set mode 0644)."
  elif grep -Eq '^[[:space:]]*umask[[:space:]]+(0027|027)([[:space:]]*#.*|[[:space:]]*)$' /etc/profile.d/umask.sh 2>/dev/null; then
    c2_pass=true
    c2_msg="/etc/profile.d/umask.sh is readable and configures umask 0027."
    score=$((score + 25))
  else
    c2_msg="/etc/profile.d/umask.sh does not set umask 0027."
  fi
fi

# Check 3 (25 pts): Fresh login shell reports umask 0027
c3_pass=false
c3_msg="A fresh login shell for tester did not report umask 0027."
_reported=$(su -l tester -c 'umask' 2>/dev/null | tail -n 1 | tr -d '[:space:]' || true)
if [ "$_reported" = "0027" ]; then
  c3_pass=true
  c3_msg="Fresh login shell (su -l tester) reports umask 0027."
  score=$((score + 25))
fi

# Check 4 (25 pts): Fresh login shell creates files as 640 and directories as 750
c4_pass=false
c4_msg="New files and directories in a login shell did not receive 640 and 750 permissions."
_probe_dir="/tmp/umask-verify-$$"
rm -rf "$_probe_dir" 2>/dev/null || true
mkdir -p "$_probe_dir"
chown tester:tester "$_probe_dir"
_modes=$(su -l tester -c "touch '$_probe_dir/probe.txt' && mkdir '$_probe_dir/probedir' && stat -c '%a' '$_probe_dir/probe.txt' '$_probe_dir/probedir'" 2>/dev/null || true)
_fmode=$(printf '%s\n' "$_modes" | sed -n '1p')
_dmode=$(printf '%s\n' "$_modes" | sed -n '2p')
rm -rf "$_probe_dir" 2>/dev/null || true
if [ "$_fmode" = "640" ] && [ "$_dmode" = "750" ]; then
  c4_pass=true
  c4_msg="Fresh login shell creates files with mode 640 and directories with mode 750."
  score=$((score + 25))
fi

overall=false
if [ "$score" -eq "$max_score" ]; then
  overall=true
fi

printf '{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"/etc/login.defs UMASK set to 027","passed":%s,"weight":25,"message":"%s"},{"name":"/etc/profile.d/umask.sh configured and readable","passed":%s,"weight":25,"message":"%s"},{"name":"Fresh login shell reports umask 0027","passed":%s,"weight":25,"message":"%s"},{"name":"Login shell creates 640 files and 750 directories","passed":%s,"weight":25,"message":"%s"}]}\n' \
  "$overall" "$score" "$max_score" \
  "$c1_pass" "$c1_msg" \
  "$c2_pass" "$c2_msg" \
  "$c3_pass" "$c3_msg" \
  "$c4_pass" "$c4_msg"

if [ "$overall" = "true" ]; then
  exit 0
fi
exit 1
