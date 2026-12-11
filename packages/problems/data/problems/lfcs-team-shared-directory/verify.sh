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

# Check 1 (20 pts): Local group devops exists
c1_pass=false
c1_msg="Local group devops does not exist."
if getent group devops >/dev/null 2>&1; then
  c1_pass=true
  c1_msg="Local group devops exists."
  score=$((score + 20))
fi

# Check 2 (20 pts): Users alice and bob configured
c2_pass=true
c2_err=""
for _u in alice bob; do
  _passwd_entry=$(getent passwd "$_u" 2>/dev/null || true)
  if [ -z "$_passwd_entry" ]; then
    c2_pass=false
    c2_err="${c2_err}User ${_u} does not exist. "
    continue
  fi
  _home=$(printf '%s\n' "$_passwd_entry" | cut -d: -f6)
  _shell=$(printf '%s\n' "$_passwd_entry" | cut -d: -f7)
  if [ "$_shell" != "/bin/bash" ]; then
    c2_pass=false
    c2_err="${c2_err}User ${_u} login shell is not /bin/bash. "
  fi
  if [ -z "$_home" ] || [ ! -d "$_home" ]; then
    c2_pass=false
    c2_err="${c2_err}User ${_u} home directory is missing. "
  fi
  if ! user_in_group "$_u" devops; then
    c2_pass=false
    c2_err="${c2_err}User ${_u} is not in group devops. "
  fi
done
if [ "$c2_pass" = "true" ]; then
  c2_msg="Users alice and bob exist with /bin/bash, home directories, and devops membership."
  score=$((score + 20))
else
  c2_msg=$(printf '%s' "$c2_err" | sed 's/ $//')
fi

# Check 3 (20 pts): /srv/devops owned by root:devops with mode 2770
c3_pass=false
c3_msg="Directory /srv/devops does not exist."
if [ -d /srv/devops ] && [ ! -L /srv/devops ]; then
  _owner=$(stat -c '%U:%G' /srv/devops 2>/dev/null || true)
  _mode=$(stat -c '%a' /srv/devops 2>/dev/null || true)
  if [ "$_owner" = "root:devops" ] && [ "$_mode" = "2770" ]; then
    c3_pass=true
    c3_msg="Directory /srv/devops is owned by root:devops with permissions 2770."
    score=$((score + 20))
  elif [ "$_owner" != "root:devops" ] && [ "$_mode" != "2770" ]; then
    c3_msg="Directory /srv/devops must be owned by root:devops with mode 2770."
  elif [ "$_owner" != "root:devops" ]; then
    c3_msg="Directory /srv/devops must be owned by root:devops."
  else
    c3_msg="Directory /srv/devops must have mode 2770 (including the SGID bit)."
  fi
fi

# Check 4 (20 pts): Default POSIX ACL on /srv/devops grants rwx to group devops
c4_pass=false
c4_msg="Default POSIX ACL granting rwx to group devops is not set on /srv/devops."
if [ -d /srv/devops ] && [ ! -L /srv/devops ]; then
  _acl=$(getfacl -p /srv/devops 2>/dev/null || true)
  if printf '%s\n' "$_acl" | grep -Eq '^default:group:devops:rwx$'; then
    c4_pass=true
    c4_msg="Default POSIX ACL on /srv/devops grants rwx to group devops."
    score=$((score + 20))
  elif printf '%s\n' "$_acl" | grep -Eq '^default:group:devops:rwx[[:space:]]+#effective:'; then
    c4_msg="Default POSIX ACL for group devops is masked; effective permissions must be rwx."
  fi
fi

# Check 5 (20 pts): Scoped passwordless sudo for alice on /usr/bin/systemctl
c5_pass=false
c5_msg="File /etc/sudoers.d/alice does not exist."
if [ -f /etc/sudoers.d/alice ] && [ ! -L /etc/sudoers.d/alice ]; then
  _sowner=$(stat -c '%U:%G' /etc/sudoers.d/alice 2>/dev/null || true)
  _smode=$(stat -c '%a' /etc/sudoers.d/alice 2>/dev/null || true)
  if [ "$_sowner" != "root:root" ]; then
    c5_msg="/etc/sudoers.d/alice must be owned by root:root."
  elif [ "$_smode" != "440" ]; then
    c5_msg="/etc/sudoers.d/alice must have permissions 0440."
  elif ! visudo -cf /etc/sudoers.d/alice >/dev/null 2>&1 || ! visudo -c >/dev/null 2>&1; then
    c5_msg="/etc/sudoers.d/alice failed visudo syntax validation."
  elif ! getent passwd alice >/dev/null 2>&1; then
    c5_msg="User alice must exist to verify sudo privileges."
  else
    _sudo_l=$(sudo -l -U alice 2>/dev/null || true)
    if printf '%s\n' "$_sudo_l" | grep -Eq '(NOPASSWD:|\))[[:space:]]*ALL([[:space:]]*$|[[:space:]]*,)'; then
      c5_msg="User alice has overly broad sudo privileges; restrict NOPASSWD sudo to /usr/bin/systemctl only."
    elif printf '%s\n' "$_sudo_l" | grep -Eq '^[[:space:]]*\([^)]*\)[[:space:]]+NOPASSWD:[[:space:]]*/usr/bin/systemctl[[:space:]]*$'; then
      c5_pass=true
      c5_msg="/etc/sudoers.d/alice (0440) passes visudo and grants alice passwordless sudo for /usr/bin/systemctl."
      score=$((score + 20))
    else
      c5_msg="User alice does not have passwordless sudo specifically for /usr/bin/systemctl."
    fi
  fi
fi

overall=false
if [ "$score" -eq "$max_score" ]; then
  overall=true
fi

printf '{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"Local group devops exists","passed":%s,"weight":20,"message":"%s"},{"name":"Users alice and bob configured","passed":%s,"weight":20,"message":"%s"},{"name":"Shared directory /srv/devops ownership and 2770 mode","passed":%s,"weight":20,"message":"%s"},{"name":"Default POSIX ACL on /srv/devops for devops group","passed":%s,"weight":20,"message":"%s"},{"name":"Passwordless sudo for alice on /usr/bin/systemctl","passed":%s,"weight":20,"message":"%s"}]}\n' \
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
