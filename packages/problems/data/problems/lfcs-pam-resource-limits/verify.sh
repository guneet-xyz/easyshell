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

CONF="/etc/security/limits.d/app-limits.conf"

# Check 1 (20 pts): Group appworkers and user appuser configured
c1_pass=false
c1_msg="Group appworkers or user appuser is missing."
if getent group appworkers >/dev/null 2>&1; then
  _pw=$(getent passwd appuser 2>/dev/null || true)
  if [ -n "$_pw" ]; then
    _home=$(printf '%s\n' "$_pw" | cut -d: -f6)
    _shell=$(printf '%s\n' "$_pw" | cut -d: -f7)
    if [ "$_shell" != "/bin/bash" ]; then
      c1_msg="User appuser login shell must be /bin/bash."
    elif [ -z "$_home" ] || [ ! -d "$_home" ]; then
      c1_msg="User appuser home directory is missing."
    elif ! user_in_group appuser appworkers; then
      c1_msg="User appuser is not in group appworkers."
    else
      c1_pass=true
      c1_msg="Group appworkers and user appuser (/bin/bash, home dir, appworkers member) are configured."
      score=$((score + 20))
    fi
  else
    c1_msg="User appuser does not exist."
  fi
fi

# Check 2 (20 pts): limits.d drop-in exists, owned by root:root, valid 4-column syntax, no duplicates
c2_pass=false
c2_msg="File /etc/security/limits.d/app-limits.conf does not exist."
if [ -f "$CONF" ] && [ ! -L "$CONF" ]; then
  _owner=$(stat -c '%U:%G' "$CONF" 2>/dev/null || true)
  _mode=$(stat -c '%a' "$CONF" 2>/dev/null || true)
  if [ "$_owner" != "root:root" ]; then
    c2_msg="/etc/security/limits.d/app-limits.conf must be owned by root:root."
  elif [ "$_mode" != "644" ] && [ "$_mode" != "640" ] && [ "$_mode" != "600" ]; then
    c2_msg="/etc/security/limits.d/app-limits.conf must have safe permissions (e.g. 0644)."
  elif awk '
    /^[[:space:]]*(#|$)/ { next }
    {
      if (NF != 4) { bad=1; exit 1 }
      if ($2 != "soft" && $2 != "hard" && $2 != "-") { bad=1; exit 1 }
      key=$1 SUBSEP $2 SUBSEP $3
      if (seen[key]++) { dup=1; exit 2 }
      count++
    }
    END {
      if (bad || dup || count == 0) exit 1
      exit 0
    }
  ' "$CONF"; then
    c2_pass=true
    c2_msg="/etc/security/limits.d/app-limits.conf has valid 4-column syntax and no duplicate entries."
    score=$((score + 20))
  else
    c2_msg="/etc/security/limits.d/app-limits.conf has invalid syntax or duplicate conflicting entries."
  fi
fi

has_limit_rule() {
  _dom="$1"
  _type="$2"
  _item="$3"
  _val="$4"
  awk -v d="$_dom" -v t="$_type" -v it="$_item" -v v="$_val" '
    /^[[:space:]]*(#|$)/ { next }
    NF == 4 && $1 == d && $2 == t && $3 == it && $4 == v { found=1 }
    END { exit (found ? 0 : 1) }
  ' "$CONF" 2>/dev/null
}

# Check 3 (20 pts): @appworkers soft nofile 4096 and hard nofile 8192
c3_pass=false
c3_msg="Missing @appworkers soft nofile 4096 or hard nofile 8192 in /etc/security/limits.d/app-limits.conf."
if [ -f "$CONF" ] && [ ! -L "$CONF" ]; then
  if has_limit_rule '@appworkers' 'soft' 'nofile' '4096' && has_limit_rule '@appworkers' 'hard' 'nofile' '8192'; then
    c3_pass=true
    c3_msg="Configured @appworkers soft nofile 4096 and hard nofile 8192."
    score=$((score + 20))
  fi
fi

# Check 4 (20 pts): @appworkers hard nproc 256 and appuser hard core 0
c4_pass=false
c4_msg="Missing @appworkers hard nproc 256 or appuser hard core 0 in /etc/security/limits.d/app-limits.conf."
if [ -f "$CONF" ] && [ ! -L "$CONF" ]; then
  if has_limit_rule '@appworkers' 'hard' 'nproc' '256' && has_limit_rule 'appuser' 'hard' 'core' '0'; then
    c4_pass=true
    c4_msg="Configured @appworkers hard nproc 256 and appuser hard core 0."
    score=$((score + 20))
  fi
fi

# Check 5 (20 pts): Live PAM session limits verified via su -l appuser
c5_pass=false
c5_msg="Live PAM session for appuser did not enforce expected ulimits."
if [ "$c1_pass" = "true" ] && [ "$c2_pass" = "true" ]; then
  _limits=$(su -l appuser -c 'printf "%s %s %s %s\n" "$(ulimit -Sn)" "$(ulimit -Hn)" "$(ulimit -Hu)" "$(ulimit -Hc)"' 2>/dev/null | tail -n 1 || true)
  if [ "$_limits" = "4096 8192 256 0" ]; then
    c5_pass=true
    c5_msg="Live PAM session for appuser enforces soft nofile=4096, hard nofile=8192, hard nproc=256, and hard core=0."
    score=$((score + 20))
  else
    c5_msg="Live PAM session for appuser did not report expected limits (4096 8192 256 0)."
  fi
fi

overall=false
if [ "$score" -eq "$max_score" ]; then
  overall=true
fi

printf '{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"Group appworkers and user appuser configured","passed":%s,"weight":20,"message":"%s"},{"name":"Clean limits.d syntax with no duplicate entries","passed":%s,"weight":20,"message":"%s"},{"name":"@appworkers soft/hard nofile limits (4096/8192)","passed":%s,"weight":20,"message":"%s"},{"name":"@appworkers hard nproc (256) and appuser hard core (0)","passed":%s,"weight":20,"message":"%s"},{"name":"Live PAM session enforces configured ulimits","passed":%s,"weight":20,"message":"%s"}]}\n' \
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
