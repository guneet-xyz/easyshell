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

# Check 1 (20 pts): Local group ops exists
c1_pass=false
c1_msg="Local group ops does not exist."
if getent group ops >/dev/null 2>&1; then
  c1_pass=true
  c1_msg="Local group ops exists."
  score=$((score + 20))
fi

# Check 2 (20 pts): User omar configured with /bin/bash, home dir, and ops membership
c2_pass=false
c2_msg="User omar does not exist."
_pw=$(getent passwd omar 2>/dev/null || true)
if [ -n "$_pw" ]; then
  _home=$(printf '%s\n' "$_pw" | cut -d: -f6)
  _shell=$(printf '%s\n' "$_pw" | cut -d: -f7)
  _err=""
  if [ "$_shell" != "/bin/bash" ]; then
    _err="${_err}User omar login shell must be /bin/bash. "
  fi
  if [ -z "$_home" ] || [ ! -d "$_home" ]; then
    _err="${_err}User omar home directory is missing. "
  fi
  if ! user_in_group omar ops; then
    _err="${_err}User omar is not in group ops. "
  fi
  if [ -z "$_err" ]; then
    c2_pass=true
    c2_msg="User omar exists with /bin/bash, home directory, and ops group membership."
    score=$((score + 20))
  else
    c2_msg=$(printf '%s' "$_err" | sed 's/ $//')
  fi
fi

# Check 3 (20 pts): /etc/sudoers.d/ops exists with root:root ownership and mode 0440
c3_pass=false
c3_msg="File /etc/sudoers.d/ops does not exist."
if [ -f /etc/sudoers.d/ops ] && [ ! -L /etc/sudoers.d/ops ]; then
  _owner=$(stat -c '%U:%G' /etc/sudoers.d/ops 2>/dev/null || true)
  _mode=$(stat -c '%a' /etc/sudoers.d/ops 2>/dev/null || true)
  if [ "$_owner" != "root:root" ]; then
    c3_msg="/etc/sudoers.d/ops must be owned by root:root."
  elif [ "$_mode" != "440" ]; then
    c3_msg="/etc/sudoers.d/ops must have permissions 0440."
  else
    c3_pass=true
    c3_msg="/etc/sudoers.d/ops is owned by root:root with mode 0440."
    score=$((score + 20))
  fi
fi

# Check 4 (20 pts): visudo validation passes and drop-in targets %ops without wildcards
c4_pass=false
c4_msg="/etc/sudoers.d/ops is missing or invalid."
if [ -f /etc/sudoers.d/ops ] && [ ! -L /etc/sudoers.d/ops ]; then
  if ! visudo -cf /etc/sudoers.d/ops >/dev/null 2>&1 || ! visudo -c >/dev/null 2>&1; then
    c4_msg="/etc/sudoers.d/ops failed visudo syntax validation."
  elif grep -Eq '^[[:space:]]*omar[[:space:]]' /etc/sudoers.d/ops 2>/dev/null; then
    c4_msg="/etc/sudoers.d/ops must grant privileges to %ops rather than directly to omar."
  elif ! grep -Eq '^[[:space:]]*%ops[[:space:]]' /etc/sudoers.d/ops 2>/dev/null; then
    c4_msg="/etc/sudoers.d/ops does not define a rule for the %ops group."
  elif grep -Ev '^[[:space:]]*(#|$)' /etc/sudoers.d/ops 2>/dev/null | grep -Fq '*'; then
    c4_msg="/etc/sudoers.d/ops contains a wildcard (*) which is not permitted."
  else
    c4_pass=true
    c4_msg="/etc/sudoers.d/ops passes visudo validation and defines scoped %ops rules."
    score=$((score + 20))
  fi
fi

# Check 5 (20 pts): Effective sudo -l -U omar grants NOPASSWD strictly for the two required commands only
c5_pass=false
c5_msg="Cannot verify effective sudo rules for omar."
if [ "$c2_pass" = "true" ] && [ "$c3_pass" = "true" ] && [ "$c4_pass" = "true" ]; then
  _sudo_l=$(sudo -l -U omar 2>/dev/null || true)
  if printf '%s\n' "$_sudo_l" | awk '
    BEGIN { in_cmds=0; has_restart=0; has_journal=0; bad=0; seen_rule=0 }
    /^User omar may run the following commands/ { in_cmds=1; next }
    in_cmds {
      line=$0
      gsub(/^[[:space:]]+|[[:space:]]+$/, "", line)
      if (line == "") next
      if (line !~ /^\([^)]*\)[[:space:]]+/) { bad=1; next }
      sub(/^\([^)]*\)[[:space:]]+/, "", line)
      seen_rule=1
      nopass=0
      n=split(line, parts, /,/)
      for (i=1; i<=n; i++) {
        p=parts[i]
        gsub(/^[[:space:]]+|[[:space:]]+$/, "", p)
        if (p ~ /^NOPASSWD:[[:space:]]*/) {
          nopass=1
          sub(/^NOPASSWD:[[:space:]]*/, "", p)
        } else if (p ~ /^PASSWD:[[:space:]]*/) {
          nopass=0
          sub(/^PASSWD:[[:space:]]*/, "", p)
        }
        if (nopass != 1) { bad=1; continue }
        if (p == "/usr/bin/systemctl restart nginx") {
          has_restart=1
        } else if (p == "/usr/bin/journalctl") {
          has_journal=1
        } else {
          bad=1
        }
      }
    }
    END {
      if (seen_rule && has_restart && has_journal && !bad) exit 0
      exit 1
    }
  '; then
    c5_pass=true
    c5_msg="User omar has passwordless sudo strictly for /usr/bin/systemctl restart nginx and /usr/bin/journalctl only."
    score=$((score + 20))
  else
    c5_msg="Effective sudo privileges for omar must grant NOPASSWD strictly for /usr/bin/systemctl restart nginx and /usr/bin/journalctl with no extra commands or ALL wildcards."
  fi
fi

overall=false
if [ "$score" -eq "$max_score" ]; then
  overall=true
fi

printf '{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"Local group ops exists","passed":%s,"weight":20,"message":"%s"},{"name":"User omar configured in ops group","passed":%s,"weight":20,"message":"%s"},{"name":"/etc/sudoers.d/ops ownership and 0440 mode","passed":%s,"weight":20,"message":"%s"},{"name":"visudo validation and %%ops group targeting","passed":%s,"weight":20,"message":"%s"},{"name":"Least-privilege NOPASSWD commands verified","passed":%s,"weight":20,"message":"%s"}]}\n' \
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
