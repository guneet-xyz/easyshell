#!/bin/sh
set -u

score=0
max_score=100
AUDIT="/srv/ops/pkg-audit.txt"

# Check 1 (25 pts): ops-diag is properly installed in dpkg database with version 1.2.0
c1_pass=false
c1_msg="Package ops-diag is not installed in the dpkg database."
_status=$(dpkg-query -W -f='${Status}' ops-diag 2>/dev/null || true)
_ver=$(dpkg-query -W -f='${Version}' ops-diag 2>/dev/null || true)
if [ "$_status" = "install ok installed" ] && [ "$_ver" = "1.2.0" ]; then
  c1_pass=true
  c1_msg="Package ops-diag version 1.2.0 is properly installed via dpkg."
  score=$((score + 25))
elif [ -n "$_status" ]; then
  c1_msg="Package ops-diag status is '${_status}' (version '${_ver}'), expected 'install ok installed' version 1.2.0."
fi

# Check 2 (25 pts): /usr/local/bin/ops-diag binary works cleanly
c2_pass=false
c2_msg="Binary /usr/local/bin/ops-diag is missing or not executable."
if [ -x /usr/local/bin/ops-diag ]; then
  _out=$(/usr/local/bin/ops-diag 2>/dev/null || true)
  if [ "$_out" = "ops-diag 1.2.0 ok" ]; then
    c2_pass=true
    c2_msg="Binary /usr/local/bin/ops-diag runs cleanly and prints 'ops-diag 1.2.0 ok'."
    score=$((score + 25))
  else
    c2_msg="/usr/local/bin/ops-diag output did not match 'ops-diag 1.2.0 ok'."
  fi
fi

# Check 3 (25 pts): /srv/ops/pkg-audit.txt contains JQ_PKG=jq and OPS_DIAG_VERSION=1.2.0
c3_pass=false
c3_msg="Audit file /srv/ops/pkg-audit.txt does not exist."
if [ -f "$AUDIT" ]; then
  _jq=$(awk -F= '/^JQ_PKG=/ {print $2; exit}' "$AUDIT" 2>/dev/null | tr -d ' \r')
  _ov=$(awk -F= '/^OPS_DIAG_VERSION=/ {print $2; exit}' "$AUDIT" 2>/dev/null | tr -d ' \r')
  if [ "$_jq" = "jq" ] && [ "$_ov" = "1.2.0" ]; then
    c3_pass=true
    c3_msg="/srv/ops/pkg-audit.txt contains accurate JQ_PKG=jq and OPS_DIAG_VERSION=1.2.0 entries."
    score=$((score + 25))
  else
    c3_msg="/srv/ops/pkg-audit.txt must contain exact lines JQ_PKG=jq and OPS_DIAG_VERSION=1.2.0."
  fi
fi

# Check 4 (25 pts): /srv/ops/pkg-audit.txt lists the files installed by ops-diag
c4_pass=false
c4_msg="Audit file /srv/ops/pkg-audit.txt does not exist."
if [ -f "$AUDIT" ]; then
  if grep -Eq '^[[:space:]]*/etc/ops-diag\.conf[[:space:]]*$' "$AUDIT" && \
     grep -Eq '^[[:space:]]*/usr/local/bin/ops-diag[[:space:]]*$' "$AUDIT"; then
    c4_pass=true
    c4_msg="/srv/ops/pkg-audit.txt lists both installed files (/etc/ops-diag.conf and /usr/local/bin/ops-diag)."
    score=$((score + 25))
  else
    c4_msg="/srv/ops/pkg-audit.txt must list both /etc/ops-diag.conf and /usr/local/bin/ops-diag (one per line)."
  fi
fi

overall=false
if [ "$score" -eq "$max_score" ]; then
  overall=true
fi

printf '{"passed":%s,"score":%d,"max_score":%d,"checks":[{"name":"ops-diag installed via dpkg","passed":%s,"weight":25,"message":"%s"},{"name":"ops-diag binary executes cleanly","passed":%s,"weight":25,"message":"%s"},{"name":"Audit records JQ_PKG and OPS_DIAG_VERSION","passed":%s,"weight":25,"message":"%s"},{"name":"Audit lists files installed by ops-diag","passed":%s,"weight":25,"message":"%s"}]}\n' \
  "$overall" "$score" "$max_score" \
  "$c1_pass" "$c1_msg" \
  "$c2_pass" "$c2_msg" \
  "$c3_pass" "$c3_msg" \
  "$c4_pass" "$c4_msg"

if [ "$overall" = "true" ]; then
  exit 0
fi
exit 1
