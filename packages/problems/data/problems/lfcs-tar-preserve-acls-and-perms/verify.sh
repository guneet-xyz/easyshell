#!/bin/sh
set -u

score=0
max_score=100

tmp_extract=$(mktemp -d)
trap 'rm -rf "$tmp_extract"' EXIT

# Check 1 (25 pts): /srv/backups/project.tar.gz is a valid gzip tar archive preserving ACLs
c1_pass=false
c1_msg="Archive /srv/backups/project.tar.gz does not exist."
if [ -f /srv/backups/project.tar.gz ]; then
  if ! gzip -t /srv/backups/project.tar.gz >/dev/null 2>&1; then
    c1_msg="/srv/backups/project.tar.gz is not a valid gzip-compressed file."
  elif ! tar --acls --xattrs -xpzf /srv/backups/project.tar.gz -C "$tmp_extract" >/dev/null 2>&1; then
    c1_msg="/srv/backups/project.tar.gz could not be extracted with tar --acls --xattrs -xpzf."
  else
    probe_audit=""
    for cand in \
      "$tmp_extract/project/reports/audit.txt" \
      "$tmp_extract/reports/audit.txt" \
      "$tmp_extract/srv/project/reports/audit.txt"; do
      if [ -f "$cand" ]; then
        probe_audit="$cand"
        break
      fi
    done
    if [ -z "$probe_audit" ]; then
      c1_msg="Archive /srv/backups/project.tar.gz does not contain reports/audit.txt."
    elif getfacl -p "$probe_audit" 2>/dev/null | grep -Eq '^user:auditor:r--$'; then
      c1_pass=true
      c1_msg="Archive /srv/backups/project.tar.gz is a valid gzip tarball with POSIX ACLs preserved."
      score=$((score + 25))
    else
      c1_msg="Archive /srv/backups/project.tar.gz does not contain the preserved user:auditor:r-- ACL (recreate with --acls --xattrs)."
    fi
  fi
fi

# Check 2 (25 pts): /srv/restored/project exists with intact file contents
c2_pass=false
c2_msg="Restored directory /srv/restored/project does not exist."
if [ -d /srv/restored/project ]; then
  if [ ! -f /srv/restored/project/configs/app.conf ] || [ ! -f /srv/restored/project/reports/audit.txt ]; then
    c2_msg="Expected restored files under /srv/restored/project/configs/app.conf and reports/audit.txt are missing."
  elif ! cmp -s /srv/project/configs/app.conf /srv/restored/project/configs/app.conf || ! cmp -s /srv/project/reports/audit.txt /srv/restored/project/reports/audit.txt; then
    c2_msg="Restored file contents under /srv/restored/project do not match /srv/project."
  else
    c2_pass=true
    c2_msg="Restored files under /srv/restored/project match /srv/project."
    score=$((score + 25))
  fi
fi

# Check 3 (25 pts): Ownership (builder:devs) and modes (2750 dirs, 640 files) preserved
c3_pass=false
c3_msg="Restored directory /srv/restored/project does not exist."
if [ -d /srv/restored/project ]; then
  perm_ok=true
  perm_err=""
  for _d in /srv/restored/project /srv/restored/project/configs /srv/restored/project/reports; do
    if [ ! -d "$_d" ]; then
      perm_ok=false
      perm_err="Missing directory ${_d}."
      break
    fi
    _o=$(stat -c '%U:%G' "$_d" 2>/dev/null || true)
    _m=$(stat -c '%a' "$_d" 2>/dev/null || true)
    if [ "$_o" != "builder:devs" ] || [ "$_m" != "2750" ]; then
      perm_ok=false
      perm_err="Directory ${_d} must be owned by builder:devs with mode 2750."
      break
    fi
  done
  if [ "$perm_ok" = "true" ]; then
    for _f in /srv/restored/project/configs/app.conf /srv/restored/project/reports/audit.txt; do
      if [ ! -f "$_f" ]; then
        perm_ok=false
        perm_err="Missing file ${_f}."
        break
      fi
      _o=$(stat -c '%U:%G' "$_f" 2>/dev/null || true)
      _m=$(stat -c '%a' "$_f" 2>/dev/null || true)
      if [ "$_o" != "builder:devs" ] || [ "$_m" != "640" ]; then
        perm_ok=false
        perm_err="File ${_f} must be owned by builder:devs with mode 0640."
        break
      fi
    done
  fi
  if [ "$perm_ok" = "true" ]; then
    c3_pass=true
    c3_msg="Ownership (builder:devs), SGID directory modes (2750), and file modes (0640) were preserved."
    score=$((score + 25))
  else
    c3_msg="$perm_err"
  fi
fi

# Check 4 (25 pts): Restored POSIX ACL user:auditor:r-- preserved on audit.txt
c4_pass=false
c4_msg="Restored file /srv/restored/project/reports/audit.txt does not exist."
if [ -f /srv/restored/project/reports/audit.txt ]; then
  _acl=$(getfacl -p /srv/restored/project/reports/audit.txt 2>/dev/null || true)
  if printf '%s\n' "$_acl" | grep -Eq '^user:auditor:r--$'; then
    c4_pass=true
    c4_msg="POSIX ACL user:auditor:r-- was preserved on /srv/restored/project/reports/audit.txt."
    score=$((score + 25))
  else
    c4_msg="POSIX ACL user:auditor:r-- is missing on /srv/restored/project/reports/audit.txt."
  fi
fi

overall=false
if [ "$score" -eq "$max_score" ]; then
  overall=true
fi

printf '{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"Gzipped tar archive preserves POSIX ACLs","passed":%s,"weight":25,"message":"%s"},{"name":"Project files restored to /srv/restored/project","passed":%s,"weight":25,"message":"%s"},{"name":"Ownership and SGID/file permissions preserved","passed":%s,"weight":25,"message":"%s"},{"name":"POSIX ACL preserved on restored audit.txt","passed":%s,"weight":25,"message":"%s"}]}\n' \
  "$overall" "$score" "$max_score" \
  "$c1_pass" "$c1_msg" \
  "$c2_pass" "$c2_msg" \
  "$c3_pass" "$c3_msg" \
  "$c4_pass" "$c4_msg"

if [ "$overall" = "true" ]; then
  exit 0
fi
exit 1
