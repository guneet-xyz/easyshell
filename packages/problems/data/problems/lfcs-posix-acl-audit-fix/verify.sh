#!/bin/sh
set -u

score=0
max_score=100

ALL_PATHS="/srv/reports /srv/reports/2026 /srv/reports/summary.txt /srv/reports/2026/q1.csv"
DIR_PATHS="/srv/reports /srv/reports/2026"

has_effective_acl() {
  _acl="$1"
  _prefix="$2"
  _perm="$3"
  if printf '%s\n' "$_acl" | grep -Eq "^${_prefix}:${_perm}$"; then
    return 0
  fi
  if printf '%s\n' "$_acl" | grep -Eq "^${_prefix}:[^#]+#effective:${_perm}$"; then
    return 0
  fi
  return 1
}

# Check 1 (20 pts): No other permissions on any path or default ACL under /srv/reports
c1_pass=true
c1_msg="All other permissions are stripped across /srv/reports and default ACLs."
for _p in $ALL_PATHS; do
  if [ ! -e "$_p" ]; then
    c1_pass=false
    c1_msg="Expected path $_p is missing."
    break
  fi
  _acl=$(getfacl -p "$_p" 2>/dev/null || true)
  if ! printf '%s\n' "$_acl" | grep -Eq '^other::---$'; then
    c1_pass=false
    c1_msg="Other permissions must be --- on $_p."
    break
  fi
done
if [ "$c1_pass" = "true" ]; then
  for _d in $DIR_PATHS; do
    _acl=$(getfacl -p "$_d" 2>/dev/null || true)
    if ! printf '%s\n' "$_acl" | grep -Eq '^default:other::---$'; then
      c1_pass=false
      c1_msg="Default other ACL must be --- on directory $_d."
      break
    fi
  done
fi
if [ "$c1_pass" = "true" ]; then
  score=$((score + 20))
fi

# Check 2 (20 pts): Stale user staleuser removed from all access and default ACLs
c2_pass=true
c2_msg="Stale user staleuser ACL entries are completely removed."
for _p in $ALL_PATHS; do
  if [ ! -e "$_p" ]; then
    c2_pass=false
    c2_msg="Expected path $_p is missing."
    break
  fi
  _acl=$(getfacl -p "$_p" 2>/dev/null || true)
  if printf '%s\n' "$_acl" | grep -Eq '^(default:)?user:staleuser:'; then
    c2_pass=false
    c2_msg="Stale ACL entry for staleuser still exists on $_p."
    break
  fi
done
if [ "$c2_pass" = "true" ]; then
  score=$((score + 20))
fi

# Check 3 (20 pts): Access ACL grants effective r-x to auditor recursively
c3_pass=true
c3_msg="Access ACL grants effective r-x to auditor across /srv/reports and all existing files."
for _p in $ALL_PATHS; do
  if [ ! -e "$_p" ]; then
    c3_pass=false
    c3_msg="Expected path $_p is missing."
    break
  fi
  _acl=$(getfacl -p "$_p" 2>/dev/null || true)
  if ! has_effective_acl "$_acl" 'user:auditor' 'r-x'; then
    c3_pass=false
    c3_msg="Access ACL for user auditor must grant effective r-x on $_p."
    break
  fi
done
if [ "$c3_pass" = "true" ]; then
  score=$((score + 20))
fi

# Check 4 (20 pts): Access ACL grants effective rwx to finance recursively
c4_pass=true
c4_msg="Access ACL grants effective rwx to finance across /srv/reports and all existing files."
for _p in $ALL_PATHS; do
  if [ ! -e "$_p" ]; then
    c4_pass=false
    c4_msg="Expected path $_p is missing."
    break
  fi
  _acl=$(getfacl -p "$_p" 2>/dev/null || true)
  if ! has_effective_acl "$_acl" 'group:finance' 'rwx'; then
    c4_pass=false
    c4_msg="Access ACL for group finance must grant effective rwx on $_p."
    break
  fi
done
if [ "$c4_pass" = "true" ]; then
  score=$((score + 20))
fi

# Check 5 (20 pts): Default ACL on directories grants effective r-x to auditor and rwx to finance
c5_pass=true
c5_msg="Default ACLs on /srv/reports and /srv/reports/2026 grant auditor r-x and finance rwx."
for _d in $DIR_PATHS; do
  if [ ! -d "$_d" ]; then
    c5_pass=false
    c5_msg="Expected directory $_d is missing."
    break
  fi
  _acl=$(getfacl -p "$_d" 2>/dev/null || true)
  if ! has_effective_acl "$_acl" 'default:user:auditor' 'r-x'; then
    c5_pass=false
    c5_msg="Default ACL on $_d must grant effective r-x to user auditor."
    break
  fi
  if ! has_effective_acl "$_acl" 'default:group:finance' 'rwx'; then
    c5_pass=false
    c5_msg="Default ACL on $_d must grant effective rwx to group finance."
    break
  fi
done
if [ "$c5_pass" = "true" ]; then
  score=$((score + 20))
fi

overall=false
if [ "$score" -eq "$max_score" ]; then
  overall=true
fi

printf '{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"World (other) access removed recursively and in defaults","passed":%s,"weight":20,"message":"%s"},{"name":"Stale user staleuser ACL entries removed","passed":%s,"weight":20,"message":"%s"},{"name":"Recursive access ACL grants auditor r-x","passed":%s,"weight":20,"message":"%s"},{"name":"Recursive access ACL grants finance rwx","passed":%s,"weight":20,"message":"%s"},{"name":"Default ACLs on directories for auditor and finance","passed":%s,"weight":20,"message":"%s"}]}\n' \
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
