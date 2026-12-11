#!/bin/sh
set -u

score=0
max_score=100

has_ll_alias() {
  _file="$1"
  if [ ! -f "$_file" ]; then
    return 1
  fi
  _last=$(grep -E '^[[:space:]]*alias[[:space:]]+ll=' "$_file" 2>/dev/null | tail -n 1 || true)
  case "$_last" in
    *"alias ll='ls -la'"*|*'alias ll="ls -la"'*)
      return 0
      ;;
    *)
      return 1
      ;;
  esac
}

has_exact_readme() {
  _file="$1"
  if [ ! -f "$_file" ] || [ -L "$_file" ]; then
    return 1
  fi
  _content=$(cat "$_file" 2>/dev/null || true)
  [ "$_content" = "Welcome to the engineering server." ]
}

# Check 1 (20 pts): /etc/skel/README.txt exists with exact required text
c1_pass=false
c1_msg="/etc/skel/README.txt is missing or does not contain the exact required text."
if has_exact_readme /etc/skel/README.txt; then
  c1_pass=true
  c1_msg="/etc/skel/README.txt exists with the exact required text."
  score=$((score + 20))
fi

# Check 2 (20 pts): /etc/skel/projects directory exists with mode 0750
c2_pass=false
c2_msg="/etc/skel/projects directory does not exist."
if [ -d /etc/skel/projects ] && [ ! -L /etc/skel/projects ]; then
  _mode=$(stat -c '%a' /etc/skel/projects 2>/dev/null || true)
  if [ "$_mode" = "750" ]; then
    c2_pass=true
    c2_msg="/etc/skel/projects exists with mode 0750."
    score=$((score + 20))
  else
    c2_msg="/etc/skel/projects must have mode 0750."
  fi
fi

# Check 3 (20 pts): /etc/skel/.bashrc defines alias ll='ls -la'
c3_pass=false
c3_msg="/etc/skel/.bashrc does not define alias ll='ls -la' as the active ll alias."
if has_ll_alias /etc/skel/.bashrc; then
  c3_pass=true
  c3_msg="/etc/skel/.bashrc defines alias ll='ls -la'."
  score=$((score + 20))
fi

check_dev_user() {
  _u="$1"
  _err=""
  _pw=$(getent passwd "$_u" 2>/dev/null || true)
  if [ -z "$_pw" ]; then
    printf 'User %s does not exist.' "$_u"
    return 1
  fi
  _home=$(printf '%s\n' "$_pw" | cut -d: -f6)
  _shell=$(printf '%s\n' "$_pw" | cut -d: -f7)
  if [ "$_shell" != "/bin/bash" ]; then
    _err="${_err}Shell must be /bin/bash. "
  fi
  if [ "$_home" != "/home/$_u" ] || [ ! -d "/home/$_u" ]; then
    _err="${_err}Home /home/$_u missing. "
  else
    if ! has_exact_readme "/home/$_u/README.txt"; then
      _err="${_err}README.txt missing or wrong content. "
    elif [ "$(stat -c '%U:%G' "/home/$_u/README.txt" 2>/dev/null || true)" != "$_u:$_u" ]; then
      _err="${_err}README.txt ownership must be $_u:$_u. "
    fi
    if [ ! -d "/home/$_u/projects" ] || [ -L "/home/$_u/projects" ]; then
      _err="${_err}projects directory missing. "
    else
      if [ "$(stat -c '%a' "/home/$_u/projects" 2>/dev/null || true)" != "750" ]; then
        _err="${_err}projects mode must be 0750. "
      fi
      if [ "$(stat -c '%U:%G' "/home/$_u/projects" 2>/dev/null || true)" != "$_u:$_u" ]; then
        _err="${_err}projects ownership must be $_u:$_u. "
      fi
    fi
    if ! has_ll_alias "/home/$_u/.bashrc"; then
      _err="${_err}.bashrc missing alias ll='ls -la'. "
    elif [ "$(stat -c '%U:%G' "/home/$_u/.bashrc" 2>/dev/null || true)" != "$_u:$_u" ]; then
      _err="${_err}.bashrc ownership must be $_u:$_u. "
    fi
  fi
  if [ -z "$_err" ]; then
    return 0
  fi
  printf '%s' "$_err" | sed 's/ $//'
  return 1
}

# Check 4 (20 pts): User dev1 inherited skeleton with proper ownership
c4_pass=false
_u1_err=$(check_dev_user dev1)
if [ $? -eq 0 ]; then
  c4_pass=true
  c4_msg="User dev1 exists with /bin/bash and inherited README.txt, projects (0750), and .bashrc owned by dev1:dev1."
  score=$((score + 20))
else
  c4_msg="User dev1 check failed: $_u1_err"
fi

# Check 5 (20 pts): User dev2 inherited skeleton with proper ownership
c5_pass=false
_u2_err=$(check_dev_user dev2)
if [ $? -eq 0 ]; then
  c5_pass=true
  c5_msg="User dev2 exists with /bin/bash and inherited README.txt, projects (0750), and .bashrc owned by dev2:dev2."
  score=$((score + 20))
else
  c5_msg="User dev2 check failed: $_u2_err"
fi

overall=false
if [ "$score" -eq "$max_score" ]; then
  overall=true
fi

printf '{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"/etc/skel/README.txt content","passed":%s,"weight":20,"message":"%s"},{"name":"/etc/skel/projects mode 0750","passed":%s,"weight":20,"message":"%s"},{"name":"/etc/skel/.bashrc alias ll=ls -la","passed":%s,"weight":20,"message":"%s"},{"name":"User dev1 inherited skeleton and ownership","passed":%s,"weight":20,"message":"%s"},{"name":"User dev2 inherited skeleton and ownership","passed":%s,"weight":20,"message":"%s"}]}\n' \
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
