#!/bin/sh
set -u

score=0
max_score=100
PROF="/etc/profile.d/ops-env.sh"

# Check 1 (25 pts): /etc/profile.d/ops-env.sh exists, owned root:root, mode 0644, valid shell syntax
c1_pass=false
c1_msg="/etc/profile.d/ops-env.sh does not exist."
if [ -f "$PROF" ]; then
  _owner=$(stat -c '%U:%G' "$PROF" 2>/dev/null || true)
  _mode=$(stat -c '%a' "$PROF" 2>/dev/null || true)
  if [ "$_owner" != "root:root" ] || [ "$_mode" != "644" ]; then
    c1_msg="/etc/profile.d/ops-env.sh must be owned by root:root with mode 0644 (found ${_owner} ${_mode})."
  elif ! bash -n "$PROF" >/dev/null 2>&1; then
    c1_msg="/etc/profile.d/ops-env.sh contains shell syntax errors."
  else
    c1_pass=true
    c1_msg="/etc/profile.d/ops-env.sh exists with mode 0644 (root:root) and valid syntax."
    score=$((score + 25))
  fi
fi

# Check 2 (25 pts): fresh login shell exports OPS_ENV=production and EDITOR=/usr/bin/vim
c2_pass=false
c2_msg="Fresh login shell did not export OPS_ENV=production and EDITOR=/usr/bin/vim."
_env_out=$(su -s /bin/bash opsuser -c 'env -i HOME=/home/opsuser USER=opsuser bash -lc '\''printf "%s|%s" "$(printenv OPS_ENV 2>/dev/null || true)" "$(printenv EDITOR 2>/dev/null || true)"'\''' 2>/dev/null || true)
if [ "$_env_out" = "production|/usr/bin/vim" ]; then
  c2_pass=true
  c2_msg="Fresh login shell exports OPS_ENV=production and EDITOR=/usr/bin/vim."
  score=$((score + 25))
else
  c2_msg="Fresh login shell did not export OPS_ENV=production and EDITOR=/usr/bin/vim."
fi

# Check 3 (25 pts): fresh login shell resolves ops-check in PATH without clobbering standard PATH
c3_pass=false
c3_msg="Fresh login shell could not resolve ops-check via PATH."
_cmd_out=$(su -s /bin/bash opsuser -c 'env -i HOME=/home/opsuser USER=opsuser PATH=/usr/local/bin:/usr/bin:/bin bash -lc '\''p=$(command -v ops-check 2>/dev/null || true); s=$(command -v ls 2>/dev/null || true); o=$(ops-check 2>/dev/null || true); printf "%s|%s|%s" "$p" "$s" "$o"'\''' 2>/dev/null || true)
case "$_cmd_out" in
  "/opt/ops-tools/bin/ops-check|"*ls"|ops-check ok env=production")
    c3_pass=true
    c3_msg="Fresh login shell resolves /opt/ops-tools/bin/ops-check while preserving standard PATH."
    score=$((score + 25))
    ;;
  *)
    c3_msg="Login shell PATH check failed; ensure /opt/ops-tools/bin is added to PATH without overwriting standard directories."
    ;;
esac

# Check 4 (25 pts): /etc/environment sets APP_REGION=us-east-1 (valid pam_env syntax) and preserves PATH
c4_pass=false
c4_msg="/etc/environment does not define APP_REGION=us-east-1."
if [ -f /etc/environment ]; then
  if grep -Eq '^[[:space:]]*export[[:space:]]+APP_REGION=' /etc/environment; then
    c4_msg="/etc/environment must use plain KEY=VALUE syntax (remove export)."
  elif ! grep -Eq '^[[:space:]]*PATH=' /etc/environment; then
    c4_msg="/etc/environment is missing its existing PATH= entry (do not overwrite the file)."
  elif grep -Eq '^[[:space:]]*APP_REGION=("us-east-1"|'\''us-east-1'\''|us-east-1)[[:space:]]*$' /etc/environment; then
    _pam_region=$(su - opsuser -c 'printenv APP_REGION 2>/dev/null || true' 2>/dev/null || true)
    if [ "$_pam_region" = "us-east-1" ]; then
      c4_pass=true
      c4_msg="/etc/environment defines APP_REGION=us-east-1 and PAM loads it for login sessions."
      score=$((score + 25))
    else
      c4_msg="/etc/environment defines APP_REGION, but PAM login did not load APP_REGION=us-east-1."
    fi
  fi
fi

overall=false
if [ "$score" -eq "$max_score" ]; then
  overall=true
fi

printf '{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"/etc/profile.d/ops-env.sh permissions and syntax","passed":%s,"weight":25,"message":"%s"},{"name":"Login shell exports OPS_ENV and EDITOR","passed":%s,"weight":25,"message":"%s"},{"name":"Login shell resolves ops-check in PATH","passed":%s,"weight":25,"message":"%s"},{"name":"/etc/environment defines APP_REGION=us-east-1","passed":%s,"weight":25,"message":"%s"}]}\n' \
  "$overall" "$score" "$max_score" \
  "$c1_pass" "$c1_msg" \
  "$c2_pass" "$c2_msg" \
  "$c3_pass" "$c3_msg" \
  "$c4_pass" "$c4_msg"

if [ "$overall" = "true" ]; then
  exit 0
fi
exit 1
